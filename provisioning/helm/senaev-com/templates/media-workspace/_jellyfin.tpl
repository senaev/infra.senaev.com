{{- define "senaev-com.mediaWorkspace.jellyfin" -}}
{{- $fullName := printf "%s-jellyfin" .Values.name -}}
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ $fullName }}-config
  namespace: {{ .Release.Namespace }}
data:
  encoding.xml: |
{{ .Files.Get "config/jellyfin/encoding.xml" | indent 4 }}
  init-config.sh: |
{{ .Files.Get "config/jellyfin/init-config.sh" | indent 4 }}
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ $fullName }}
  namespace: {{ .Release.Namespace }}
  labels:
    app: jellyfin
    media-workspace: {{ .Values.name }}
spec:
  replicas: 1
  strategy:
    # Two pods must not use the same database, above all while a new version migrates it.
    type: Recreate
  selector:
    matchLabels:
      app: jellyfin
      media-workspace: {{ .Values.name }}
  template:
    metadata:
      labels:
        app: jellyfin
        media-workspace: {{ .Values.name }}
      annotations:
        checksum/config: {{ (.Files.Glob "config/jellyfin/*").AsConfig | sha256sum }}
    spec:
      automountServiceAccountToken: false
      securityContext:
        # The video (44) and render groups own /dev/dri on the node.
        supplementalGroups:
          - 44
          - {{ .Values.jellyfin.renderGroupId }}
        seccompProfile:
          type: RuntimeDefault
      nodeSelector:
        vps: {{ .Values.vps }}
      initContainers:
        - name: init-config
          image: busybox:1.37.0-uclibc
          securityContext:
            allowPrivilegeEscalation: false
            capabilities:
              drop: ["ALL"]
              add: ["CHOWN", "DAC_OVERRIDE", "FOWNER"]
          command: ["sh", "/provisioned/init-config.sh"]
          volumeMounts:
            - name: volumes
              mountPath: /config
              subPath: jellyfin/config
            - name: provisioned-config
              mountPath: /provisioned
              readOnly: true
      containers:
        - name: jellyfin
          image: lscr.io/linuxserver/jellyfin:12.4ubu2604-ls65
          # Not privileged: the GPU comes from the Intel GPU device plugin (intel-gpu-plugin.yaml).
          # The linuxserver image starts as root, takes ownership of /config, then runs Jellyfin
          # as PUID through s6. Only the capabilities for that are kept.
          securityContext:
            allowPrivilegeEscalation: false
            capabilities:
              drop: ["ALL"]
              add: ["CHOWN", "DAC_OVERRIDE", "FOWNER", "KILL", "SETGID", "SETUID"]
          resources:
            limits:
              gpu.intel.com/i915: 1
          env:
            - name: PUID
              value: "1000"
            - name: PGID
              value: "1000"
            - name: TZ
              value: Etc/UTC
          ports:
            - name: webui
              containerPort: 8096
          volumeMounts:
            - name: volumes
              mountPath: /config
              subPath: jellyfin/config
            - name: media
              mountPath: /media/downloads/completed
              subPath: downloads/completed
            - name: media
              mountPath: /media/never_remove
              subPath: never_remove
      volumes:
        - name: provisioned-config
          configMap:
            name: {{ $fullName }}-config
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
    app: jellyfin
    media-workspace: {{ .Values.name }}
  ports:
    - name: webui
      port: 8096
      targetPort: webui
{{- end -}}
