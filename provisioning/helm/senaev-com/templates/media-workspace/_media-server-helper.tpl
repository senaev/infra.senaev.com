{{- define "senaev-com.mediaWorkspace.mediaServerHelper" -}}
{{- $fullName := printf "%s-media-server-helper" .Values.name -}}
{{ include "senaev-com.mtlsCertificate" (dict "root" . "service" $fullName "usages" (list "server auth")) }}
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ $fullName }}
  namespace: {{ .Release.Namespace }}
  labels:
    app: media-server-helper
    media-workspace: {{ .Values.name }}
spec:
  replicas: 1
  selector:
    matchLabels:
      app: media-server-helper
      media-workspace: {{ .Values.name }}
  template:
    metadata:
      labels:
        app: media-server-helper
        media-workspace: {{ .Values.name }}
        tags.datadoghq.com/service: media-server-helper
        tags.datadoghq.com/env: prod
        tags.datadoghq.com/version: latest
      annotations:
        secret.reloader.stakater.com/reload: "senaev-com-kv-secrets"
    spec:
      securityContext:
        runAsUser: 1000
        runAsGroup: 1000
        fsGroup: 1000
      nodeSelector:
        vps: {{ .Values.vps }}
      initContainers:
        # The kubelet creates a missing subPath folder as root.
        - name: fix-permissions
          image: busybox:1.37.0-uclibc
          securityContext:
            runAsUser: 0
          command: ["chown", "1000:1000", "/downloads/completed", "/watch-torrent-files"]
          volumeMounts:
            - name: media
              mountPath: /downloads/completed
              subPath: downloads/completed
            - name: media
              mountPath: /watch-torrent-files
              subPath: downloads/watch-torrent-files
      containers:
        - name: media-server-helper
          image: ghcr.io/senaev/media-server-helper:latest
          imagePullPolicy: Always
          ports:
            # Needs a client certificate of the internal CA; only cluster-helper may call it.
            - name: mtls
              containerPort: 8443
          env:
            - name: PERCENT_TRIGGER_TO_REMOVE
              value: {{ .Values.mediaServerHelper.percentTriggerToRemove | quote }}
            - name: PERCENT_REMOVE_TARGET
              value: {{ .Values.mediaServerHelper.percentRemoveTarget | quote }}
            - name: DISK_USAGE_PATH
              value: /downloads/completed
            - name: TG_TOKEN_SENAEV_COM_BOT
              valueFrom:
                secretKeyRef:
                  name: senaev-com-kv-secrets
                  key: TG_TOKEN_SENAEV_COM_BOT
                  optional: false
            - name: TG_MEDIA_SERVER_CHAT_ID
              value: {{ .Values.telegramChatId | quote }}
          volumeMounts:
            - name: media
              mountPath: /downloads/completed
              subPath: downloads/completed
            - name: media
              mountPath: /watch-torrent-files
              subPath: downloads/watch-torrent-files
            # The whole directory, never subPath or env: only a directory mount follows renewals.
            # The path is MTLS_DIRECTORY in senaev-utils, which the service reads.
            - name: mtls
              mountPath: /etc/mtls
              readOnly: true
      volumes:
        - name: mtls
          secret:
            secretName: {{ $fullName }}-tls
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
    app: media-server-helper
    media-workspace: {{ .Values.name }}
  ports:
    - name: mtls
      port: 8443
      targetPort: mtls
{{- end -}}
