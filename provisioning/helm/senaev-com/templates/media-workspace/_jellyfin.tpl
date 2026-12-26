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
  complete-first-setup.py: |
{{ .Files.Get "config/jellyfin/complete-first-setup.py" | indent 4 }}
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
        seccompProfile:
          type: RuntimeDefault
      nodeSelector:
        vps: {{ .Values.vps }}
      affinity:
        # The same for a pod of another Deployment, which Recreate does not cover: the new pod
        # waits until the old one is gone.
        podAntiAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:
            - topologyKey: kubernetes.io/hostname
              labelSelector:
                matchLabels:
                  app: jellyfin
                  media-workspace: {{ .Values.name }}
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
          # The linuxserver image starts as root, takes ownership of /config, adds the user to the
          # group of /dev/dri, then runs Jellyfin as PUID through s6. Only the capabilities for
          # that are kept.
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
              # A TV in the same home network plays from http://<LAN IP of the node>:8096, not
              # through the public Traefik. Only IPv4: an IPv6 address of the node can be public.
              hostPort: 8096
              hostIP: 0.0.0.0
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
        - name: first-setup
          image: python:3.13-alpine
          securityContext:
            runAsNonRoot: true
            runAsUser: 1000
            runAsGroup: 1000
            allowPrivilegeEscalation: false
            capabilities:
              drop: ["ALL"]
          command: ["python", "/provisioned/complete-first-setup.py"]
          env:
            - name: JELLYFIN_ADMIN_USERNAME
              value: jellyfin_admin
            - name: JELLYFIN_ADMIN_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: senaev-com-kv-secrets
                  key: JELLYFIN_ADMIN_PASSWORD
                  optional: false
          readinessProbe:
            exec:
              command: ["test", "-f", "/tmp/ready"]
            periodSeconds: 5
          volumeMounts:
            - name: provisioned-config
              mountPath: /provisioned
              readOnly: true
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
