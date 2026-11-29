# Kubernetes manifests for the Hub

These manifests run the Hub with 2 replicas that autoscale to 10, an ingress that forwards WebSocket upgrades for `/ws/collab`, and an optional ServiceMonitor for prometheus-operator.

## Layout

| File | Purpose |
| --- | --- |
| `namespace.yaml` | Namespace |
| `configmap.yaml` | Non-secret config (`HUB_BASE_URL`, index name) |
| `secret.yaml.template` | Secret template. Do not apply it directly. |
| `deployment.yaml` | Hub Deployment (2 replicas, non-root, read-only filesystem) |
| `service.yaml` | ClusterIP on port 80, forwarding to the Hub on 3000 |
| `ingress.yaml` | nginx Ingress with TLS and WebSocket support |
| `hpa.yaml` | HorizontalPodAutoscaler, 2 to 10 replicas on CPU and memory |
| `servicemonitor.yaml` | prometheus-operator scrape config (optional) |
| `kustomization.yaml` | Bundles everything except the secret template |

## Apply

1. Build and push the image to a registry your cluster can pull from:

   ```bash
   docker build -t YOUR_REGISTRY/godpherhack-hub:VERSION .
   docker push YOUR_REGISTRY/godpherhack-hub:VERSION
   ```

2. Set that image tag in `deployment.yaml`, and your domain in `configmap.yaml` and `ingress.yaml`.

3. Create the secret before applying anything else:

   ```bash
   kubectl create namespace godpherhack
   kubectl create secret generic godpherhack-hub-secrets \
     -n godpherhack \
     --from-literal=PINECONE_API_KEY=... \
     --from-literal=JWT_SECRET=$(openssl rand -hex 32) \
     --from-literal=GITHUB_CLIENT_ID=... \
     --from-literal=GITHUB_CLIENT_SECRET=... \
     --from-literal=ANTHROPIC_API_KEY=...
   ```

4. Apply the rest:

   ```bash
   kubectl apply -k deploy/k8s/
   ```

To validate without a cluster, run `kubectl apply --dry-run=client -k deploy/k8s/`.

## Not included yet

- **Cross-pod collaboration.** Presence and the activity feed live in memory per pod, so users only see peers on the same pod. Ingress session affinity is a workaround; Redis Pub/Sub is the real fix.
- **Network policies** restricting egress to GitHub, the vector store, and the model provider.
- **PodDisruptionBudget.** Rolling updates already avoid downtime, but a budget is still good hygiene.
- **Service mesh or mTLS** between Hub instances.
