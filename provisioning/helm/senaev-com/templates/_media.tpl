{{/* The media folder on the node: downloads and never_remove of qBittorrent, apart from the
config of any service. qBittorrent, Jellyfin, Unmanic and media-server-helper mount folders of it.
Filebrowser and WebDAV mount all of it as one volume at /data, so a move between downloads and
never_remove is a rename on one file system: with a mount per folder, the kernel refuses it
(EXDEV) and both apps fail the move. */}}
{{- define "senaev-com.mediaPath" -}}
{{ .Values.global.mediaServerStoragePath }}/{{ .Values.media.volumePath }}
{{- end -}}

{{/* `type: Directory`: qBittorrent creates the folder, so a wrong path makes the pod wait
instead of creating an empty folder. */}}
{{- define "senaev-com.sharedMediaFolders.volumes" -}}
- name: media
  hostPath:
    path: {{ include "senaev-com.mediaPath" . }}
    type: Directory
{{- end -}}

{{- define "senaev-com.sharedMediaFolders.volumeMounts" -}}
- name: media
  mountPath: /data
{{- end -}}
