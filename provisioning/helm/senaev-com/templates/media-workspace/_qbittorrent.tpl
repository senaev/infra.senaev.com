{{- define "senaev-com.mediaWorkspace.qbittorrent" -}}
{{- $fullName := printf "%s-qbittorrent" .Values.name -}}
{{ include "internalMtls.certificate" (dict "root" . "service" $fullName "usages" (list "client auth")) }}
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ $fullName }}-config
  namespace: {{ .Release.Namespace }}
data:
{{ (.Files.Glob "config/qbittorrent/*").AsConfig | indent 2 }}
---
# The sidecar reads the temporary password of the web UI from the log of its own pod.
apiVersion: v1
kind: ServiceAccount
metadata:
  name: {{ $fullName }}-log-reader
  namespace: {{ .Release.Namespace }}
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: {{ $fullName }}-log-reader
  namespace: {{ .Release.Namespace }}
rules:
  - apiGroups: [""]
    resources: ["pods", "pods/log"]
    verbs: ["get"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: {{ $fullName }}-log-reader
  namespace: {{ .Release.Namespace }}
subjects:
  - kind: ServiceAccount
    name: {{ $fullName }}-log-reader
    namespace: {{ .Release.Namespace }}
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: {{ $fullName }}-log-reader
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ $fullName }}
  namespace: {{ .Release.Namespace }}
  labels:
    app: qbittorrent
    media-workspace: {{ .Values.name }}
spec:
  replicas: 1
  strategy:
    # Two pods must not use the same config folder and host port.
    type: Recreate
  selector:
    matchLabels:
      app: qbittorrent
      media-workspace: {{ .Values.name }}
  template:
    metadata:
      labels:
        app: qbittorrent
        media-workspace: {{ .Values.name }}
      annotations:
        secret.reloader.stakater.com/reload: "senaev-com-kv-secrets"
        configmap.reloader.stakater.com/reload: "{{ $fullName }}-config"
    spec:
      serviceAccountName: {{ $fullName }}-log-reader
      securityContext:
        runAsUser: 1000
        runAsGroup: 1000
        fsGroup: 1000
      nodeSelector:
        vps: {{ .Values.vps }}
      initContainers:
        - name: init-folders
          image: busybox:1.37.0-uclibc
          securityContext:
            runAsUser: 0
          command:
            - sh
            - -c
            - |
              set -eu
              mkdir -p /config/qBittorrent
              cp /provisioned/qBittorrent.conf /provisioned/watched_folders.json /config/qBittorrent/
              cd /downloads
              mkdir -p completed incomplete watch-torrent-files archive-torrent-files
              chown -R 1000:1000 /config /downloads /never_remove
          volumeMounts:
            - name: volumes
              mountPath: /config
              subPath: qbittorrent/config
            - name: media
              mountPath: /downloads
              subPath: downloads
            - name: media
              mountPath: /never_remove
              subPath: never_remove
            - name: provisioned-config
              mountPath: /provisioned
              readOnly: true
      containers:
        - name: qbittorrent
          image: lscr.io/linuxserver/qbittorrent:5.1.4
          env:
            - name: PUID
              value: "1000"
            - name: PGID
              value: "1000"
            - name: TZ
              value: Etc/UTC
            - name: WEBUI_PORT
              value: "9001"
            - name: TORRENTING_PORT
              value: "6881"
            # For tg-notify.sh.
            - name: CLUSTER_HELPER_URL
              value: {{ include "internalMtls.url" (dict "service" "cluster-helper" "namespace" .Release.Namespace) }}
          ports:
            - name: webui
              containerPort: 9001
            - name: torrent-tcp
              containerPort: 6881
              hostPort: 6881
            - name: torrent-udp
              protocol: UDP
              containerPort: 6881
              hostPort: 6881
          volumeMounts:
            - name: volumes
              mountPath: /config
              subPath: qbittorrent/config
            - name: media
              mountPath: /downloads
              subPath: downloads
            - name: media
              mountPath: /never_remove
              subPath: never_remove
            - name: provisioned-config
              mountPath: /scripts/tg-notify.sh
              subPath: tg-notify.sh
              readOnly: true
            # Never subPath: only a directory mount follows renewals.
            - name: mtls
              mountPath: /etc/mtls
              readOnly: true
        - name: webui-credentials-configurer
          image: python:3.13-alpine
          command:
            - python
            - /provisioned/configure-webui-credentials.py
          env:
            - name: POD_NAME
              valueFrom:
                fieldRef:
                  fieldPath: metadata.name
            - name: POD_NAMESPACE
              valueFrom:
                fieldRef:
                  fieldPath: metadata.namespace
            - name: QBITTORRENT_WEBUI_USERNAME
              value: qbittorrent_admin
            - name: QBITTORRENT_WEBUI_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: senaev-com-kv-secrets
                  key: QBITTORRENT_WEBUI_PASSWORD
                  optional: false
          volumeMounts:
            - name: provisioned-config
              mountPath: /provisioned
              readOnly: true
      volumes:
        - name: provisioned-config
          configMap:
            name: {{ $fullName }}-config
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
    app: qbittorrent
    media-workspace: {{ .Values.name }}
  ports:
    - name: webui
      port: 9001
      targetPort: webui
{{- end -}}
