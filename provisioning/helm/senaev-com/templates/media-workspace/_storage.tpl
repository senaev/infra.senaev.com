{{/* The two folders on the disk of the workspace: `media` has the downloads and never_remove, `volumes`
has a folder with the data of each service. `type: Directory`: they are created by hand on the disk,
so when the disk is not mounted, the pod waits and does not write to the root disk of the node. */}}
{{- define "senaev-com.mediaWorkspace.storageVolumes" -}}
- name: media
  hostPath:
    path: {{ .Values.storageRoot }}/media
    type: Directory
- name: volumes
  hostPath:
    path: {{ .Values.storageRoot }}/volumes
    type: Directory
{{- end -}}
