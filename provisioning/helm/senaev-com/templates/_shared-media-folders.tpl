{{/* The media that Filebrowser and WebDAV share at /data: the qBittorrent volume folder, never
the whole media disk, which also holds the config of the other services. It is one mount, so a
move between downloads and never_remove is a rename on one file system: with a mount per folder,
the kernel refuses it (EXDEV) and both apps fail the move. The config folder of qBittorrent (its
password hash) is hidden under an empty read-only volume. qBittorrent creates the folder, so
`type: Directory` makes the pod wait instead of creating an empty folder on a wrong path. */}}
{{- define "senaev-com.sharedMediaFolders.volumes" -}}
- name: media
  hostPath:
    path: {{ .Values.global.mediaServerStoragePath }}/{{ .Values.qbittorrent.volumePath }}
    type: Directory
- name: media-hidden-qbittorrent-config
  emptyDir:
    medium: Memory
    sizeLimit: 1Mi
{{- end -}}

{{- define "senaev-com.sharedMediaFolders.volumeMounts" -}}
- name: media
  mountPath: /data
# The same folder as the config volume of qbittorrent.yaml.
- name: media-hidden-qbittorrent-config
  mountPath: /data/config
  readOnly: true
{{- end -}}
