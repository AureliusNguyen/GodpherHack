# Observability

Prometheus and Grafana for the Hub, with a dashboard provisioned automatically.

![Grafana dashboard for the Hub](../../docs/assets/grafana.png)

## Run locally

From the repository root:

```bash
docker compose -f docker-compose.yml -f docker-compose.observability.yml up -d
```

| Service | URL |
| --- | --- |
| Hub | http://localhost:3000 |
| Prometheus | http://localhost:9090 |
| Grafana | http://localhost:3001 (login `admin` / `admin`) |

The dashboard appears in Grafana's `GodpherHack` folder.

## Files

| File | Purpose |
| --- | --- |
| `prometheus.yml` | One scrape job against `hub:3000/metrics` every 15 seconds. |
| `grafana/provisioning/datasources/prometheus.yml` | Adds Prometheus as the default datasource. |
| `grafana/provisioning/dashboards/godpherhack.yml` | Loads dashboards from `/var/lib/grafana/dashboards`. |
| `grafana/dashboards/godpherhack.json` | The dashboard: request rate by route, p95 latency, agent runs, Pinecone operations, 5xx rate, and model tokens. |

## In Kubernetes

Use kube-prometheus-stack with the ServiceMonitor in `deploy/k8s/servicemonitor.yaml`. Import the dashboard JSON through the Grafana UI, or put it in a ConfigMap labeled `grafana_dashboard: "1"` so the sidecar loads it.
