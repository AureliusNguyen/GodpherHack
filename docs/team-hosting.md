# Team hosting and authorization

Status: hosting URL configuration is implemented; the PostgreSQL workspace model and RLS below are the next implementation milestone. The current Hub authenticates users but shares one corpus and collaboration feed across authenticated users. Deploy one Hub per trusted group until workspace authorization is enforced.

## Hosting contract

A team owns its Hub deployment, public base URL, OAuth application, signing secret, storage, and embedding endpoint. Clients select that URL with `--hub` or `HUB_BASE_URL`; the deprecated `HUB_URL` remains a fallback. The server uses `HUB_BASE_URL` to construct the GitHub callback. Reverse proxies must forward HTTP requests and WebSocket upgrades, and strip any configured URL path prefix before forwarding to the Hub.

The CLI currently stores one active Hub login. Logging into another Hub replaces that credential; switching back requires signing in again. Equivalent URLs with trailing slashes are normalized. Retrieval caches include both the normalized Hub URL and signed-in session identity, preventing reuse across different hosts or sessions.

Chat-model credentials remain in the CLI/provider runtime. Hub database credentials, embedding credentials, and OAuth secrets stay in the Hub deployment. PostgreSQL and vector-store hosting can be local, managed, or on separate private hosts. Neither service choice belongs in workflow logic.

## PostgreSQL as the team source of truth

Use PostgreSQL for durable users, external auth identities, workspaces, memberships, collections, source/chunk metadata, runs, artifact ownership, and index revisions. Keep GitHub OAuth behind an identity-provider boundary so an OIDC provider can be added without changing repository or workflow code. Map `(issuer, subject)` to an internal user ID; do not use a mutable GitHub login as the ownership key.

Each tenant-owned record carries a workspace ID. Memberships carry explicit owner/admin/member/viewer roles, with separate read and write permissions. Identity is derived from the Hub-verified session; client-supplied user IDs and workspace IDs never establish access by themselves. Workspace access must be checked against durable memberships rather than a long-lived role claim alone.

PostgreSQL [row security policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) should enforce ownership and membership for reads and writes using `USING` and `WITH CHECK`. Run requests under a role that is neither a table owner nor superuser and has no `BYPASSRLS`. Enable and force RLS on tenant-owned tables. Migrations run under a separate owner role.

After verifying the session, start a database transaction and set the internal user context using parameterized `set_config(..., true)` before querying. [Transaction-local settings](https://www.postgresql.org/docs/current/sql-set.html) end at commit or rollback, which prevents pooled connections from retaining a previous request's identity. With no authenticated context, policies should deny access. Only the trusted Hub can set this context; clients do not connect with its database credentials.

OAuth does not automatically connect a custom GitHub session to PostgreSQL RLS. The transaction boundary, identity mapping, policies, and membership checks must be implemented and tested together. A hosted Postgres or auth product is optional.

## Authorization across services

PostgreSQL policies cover PostgreSQL queries. Qdrant requires [tenant filtering](https://qdrant.tech/documentation/manage-data/multitenancy/) or isolated tenant collections, enforced by the Hub on every search, fetch, upsert, and delete. Search results must be checked against authorized source metadata before text is returned. Vector-store credentials remain server-side, and clients cannot override a mandatory workspace filter.

The same workspace boundary must cover caches, evidence files, checkpoints, events, collaboration rooms, exports, and background indexing jobs. Membership removal must revoke future API and WebSocket access and prevent cached responses from bypassing authorization. A durable index revision is needed for restart and multi-instance cache invalidation.

Acceptance requires two isolated workspaces with negative tests for list/search/get/write/delete, run artifacts, collaboration, role escalation, revoked membership, and pooled-connection reuse. These checks precede describing the platform as supporting isolated teams on one Hub.
