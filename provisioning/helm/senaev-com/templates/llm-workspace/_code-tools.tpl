{{- define "senaev-com.llmWorkspace.codeTools" -}}
{{- if .Values.codeTools.enabled }}
{{- $keys := include "senaev-com.llmWorkspace.vaultKeys" .Values.git | fromJsonArray }}
{{- $secretName := printf "%s-code-tools-env" .Values.name }}
{{ include "senaev-com.llmWorkspace.componentSecret" (dict "name" $secretName "namespace" .Release.Namespace "keys" $keys) }}
---
apiVersion: cert-manager.io/v1
kind: Certificate
metadata:
  name: {{ printf "%s-code-tools-tls" .Values.name }}
  namespace: {{ .Release.Namespace }}
spec:
  secretName: {{ printf "%s-code-tools-tls" .Values.name }}
  dnsNames:
    - {{ printf "%s-code-tools.%s.svc.cluster.local" .Values.name .Release.Namespace }}
  usages:
    - digital signature
    - server auth
  {{- toYaml .Values.global.internalMtlsCertificate | nindent 2 }}
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ printf "%s-code-tools" .Values.name }}
  namespace: {{ .Release.Namespace }}
spec:
  replicas: 1
  # One operation manager owns the shared working trees; upgrades still have a short outage.
  strategy:
    type: Recreate
  selector:
    matchLabels:
      app: {{ printf "%s-code-tools" .Values.name }}
  template:
    metadata:
      labels:
        app: {{ printf "%s-code-tools" .Values.name }}
        vps: {{ .Values.vps }}
        admission.datadoghq.com/enabled: "true"
        tags.datadoghq.com/service: code-tools
        tags.datadoghq.com/env: prod
        tags.datadoghq.com/version: latest
      annotations:
{{- include "senaev-com.llmWorkspace.reloadAnnotations" (dict "context" . "secrets" (list $secretName)) | nindent 8 }}
    spec:
{{ include "senaev-com.llmWorkspace.podAccess" . | indent 6 }}
      # ReadWriteOnce permits all workspace pods to mount the code disk on the same node.
      nodeSelector:
        vps: {{ .Values.vps }}
      initContainers:
{{ include "senaev-com.llmWorkspace.llmSecrets.container" (dict "context" . "secretName" $secretName) | indent 8 }}
      containers:
        - name: code-tools
          securityContext:
{{ include "senaev-com.llmWorkspace.containerAccess" . | indent 12 }}
          image: ghcr.io/senaev/code-tools:latest
          imagePullPolicy: Always
          ports:
            # Plain HTTP with only /health, for the kubelet, which cannot present a certificate.
            - name: health
              containerPort: 8081
            # The tool routes, behind mTLS.
            - name: mtls
              containerPort: 8443
          resources:
            requests:
              memory: 256Mi
          env:
            # The image has no user for the uid of the workspace, so HOME is set: the shell
            # tools (npm, git) write their caches there.
            - name: HOME
              value: /home/code-tools
{{- include "senaev-com.llmWorkspace.gitEnv" . | nindent 12 }}
          startupProbe:
            httpGet:
              path: /health
              port: health
            periodSeconds: 2
            failureThreshold: 60
          readinessProbe:
            httpGet:
              path: /health
              port: health
            periodSeconds: 5
          volumeMounts:
            # /AGENTS.md holds the server rules that every code tool description points to.
{{- include "senaev-com.llmWorkspace.agentVolumeMounts" (dict "context" . "gitTools" true) | nindent 12 }}
            # The whole directory, never subPath or env: only a directory mount follows renewals.
            # The path is MTLS_DIRECTORY in senaev-utils, which the service reads. The shell
            # tools run in this container, so they can read the key of the server (accepted).
            - name: mtls
              mountPath: /etc/mtls
              readOnly: true
            - name: home
              mountPath: /home/code-tools
      volumes:
        - name: mtls
          secret:
            secretName: {{ printf "%s-code-tools-tls" .Values.name }}
        - name: home
          emptyDir: {}
{{- include "senaev-com.llmWorkspace.agentVolumes" . | nindent 8 }}
---
apiVersion: v1
kind: Service
metadata:
  name: {{ printf "%s-code-tools" .Values.name }}
  namespace: {{ .Release.Namespace }}
spec:
  selector:
    app: {{ printf "%s-code-tools" .Values.name }}
  ports:
    - name: mtls
      port: 8443
      targetPort: mtls
      protocol: TCP
---
# Full-shell access remains limited to cluster-helper, which the server also allows by the name
# in its client certificate. The health port 8081 has no rule: only the kubelet uses it.
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: {{ printf "%s-code-tools" .Values.name }}
  namespace: {{ .Release.Namespace }}
spec:
  podSelector:
    matchLabels:
      app: {{ printf "%s-code-tools" .Values.name }}
  policyTypes:
    - Ingress
    - Egress
{{ include "senaev-com.llmWorkspace.egress" . }}
  ingress:
    - from:
        - podSelector:
            matchLabels:
              app: cluster-helper
      ports:
        - protocol: TCP
          port: 8443
{{- end }}
{{- end -}}
