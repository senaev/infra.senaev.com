{{- define "senaev-com.mediaWorkspace.webdav" -}}
{{- $fullName := printf "%s-webdav" .Values.name -}}
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ $fullName }}-config
  namespace: {{ .Release.Namespace }}
data:
  config.yml: |
    address: 0.0.0.0
    port: 80
    prefix: /
    directory: /data
    permissions: CRUD

    users:
      - username: webdav_admin
        password: "{env}WEBDAV_PASSWORD"
        permissions: CRUD
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ $fullName }}
  namespace: {{ .Release.Namespace }}
  labels:
    app: webdav
    media-workspace: {{ .Values.name }}
spec:
  replicas: 1
  selector:
    matchLabels:
      app: webdav
      media-workspace: {{ .Values.name }}
  template:
    metadata:
      labels:
        app: webdav
        media-workspace: {{ .Values.name }}
      annotations:
        secret.reloader.stakater.com/reload: "senaev-com-kv-secrets"
        configmap.reloader.stakater.com/reload: "{{ $fullName }}-config"
    spec:
      automountServiceAccountToken: false
      securityContext:
        runAsUser: 1000
        runAsGroup: 1000
        fsGroup: 1000
      nodeSelector:
        vps: {{ .Values.vps }}
      containers:
        - name: webdav
          image: hacdias/webdav:v5.11
          args: ["-c", "/config/config.yml"]
          env:
            - name: WEBDAV_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: senaev-com-kv-secrets
                  key: WEBDAV_RU_PASSWORD
                  optional: false
          ports:
            - name: http
              containerPort: 80
          volumeMounts:
            - name: config
              mountPath: /config
              readOnly: true
            # One mount, not one per folder: a move between downloads and never_remove must be a
            # rename on one file system.
            - name: media
              mountPath: /data
      volumes:
        - name: config
          configMap:
            name: {{ $fullName }}-config
        - name: media
          hostPath:
            path: {{ .Values.storageRoot }}/media
            type: Directory
---
apiVersion: v1
kind: Service
metadata:
  name: {{ $fullName }}
  namespace: {{ .Release.Namespace }}
spec:
  type: ClusterIP
  selector:
    app: webdav
    media-workspace: {{ .Values.name }}
  ports:
    - name: http
      port: 80
      targetPort: http
{{- end -}}
