{{- define "senaev-com.mediaWorkspace.filebrowser" -}}
{{- $fullName := printf "%s-filebrowser" .Values.name -}}
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ $fullName }}
  namespace: {{ .Release.Namespace }}
  labels:
    app: filebrowser
    media-workspace: {{ .Values.name }}
spec:
  replicas: 1
  strategy:
    # The database of Filebrowser allows only one process.
    type: Recreate
  selector:
    matchLabels:
      app: filebrowser
      media-workspace: {{ .Values.name }}
  template:
    metadata:
      labels:
        app: filebrowser
        media-workspace: {{ .Values.name }}
      annotations:
        secret.reloader.stakater.com/reload: "senaev-com-kv-secrets"
    spec:
      automountServiceAccountToken: false
      securityContext:
        runAsUser: 1000
        runAsGroup: 1000
        fsGroup: 1000
      nodeSelector:
        vps: {{ .Values.vps }}
      initContainers:
        - name: fix-permissions
          image: busybox:1.37.0-uclibc
          securityContext:
            runAsUser: 0
          command: ["chown", "-R", "1000:1000", "/config"]
          volumeMounts:
            - name: volumes
              mountPath: /config
              subPath: filebrowser/config
      containers:
        - name: filebrowser
          image: docker.io/hurlenko/filebrowser:v2.61.2
          env:
            - name: TZ
              value: Etc/UTC
            - name: FB_USERNAME
              value: filebrowser_admin
            - name: FB_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: senaev-com-kv-secrets
                  key: FILEBROWSER_PASSWORD_HASH
                  optional: false
          ports:
            - name: http
              containerPort: 8080
          resources:
            requests:
              cpu: 10m
              memory: 32Mi
            limits:
              memory: 128Mi
          volumeMounts:
            - name: volumes
              mountPath: /config
              subPath: filebrowser/config
            # One mount, not one per folder: a move between downloads and never_remove must be a
            # rename on one file system.
            - name: media
              mountPath: /data
      volumes:
{{ include "senaev-com.mediaWorkspace.storageVolumes" . | indent 8 }}
---
apiVersion: v1
kind: Service
metadata:
  name: {{ $fullName }}
  namespace: {{ .Release.Namespace }}
spec:
  type: ClusterIP
  selector:
    app: filebrowser
    media-workspace: {{ .Values.name }}
  ports:
    - name: http
      port: 8080
      targetPort: http
{{- end -}}
