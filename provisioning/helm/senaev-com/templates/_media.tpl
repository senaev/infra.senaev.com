{{/* The media folder on the node: downloads and never_remove of qBittorrent, apart from the
config of any service. qBittorrent and Jellyfin mount folders of it. */}}
{{- define "senaev-com.mediaPath" -}}
{{ .Values.global.mediaServerStoragePath }}/{{ .Values.media.volumePath }}
{{- end -}}
