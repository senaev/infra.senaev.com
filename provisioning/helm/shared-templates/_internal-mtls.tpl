{{/* Shared by several charts: each has a symlink to this file in its `templates` folder. */}}

{{/* The same name as `getMtlsName` of senaev-utils returns. */}}
{{- define "internalMtls.name" -}}
{{ .service }}.{{ .namespace }}.svc.cluster.local
{{- end -}}

{{/* The same address as `getMtlsUrl` of senaev-utils returns. */}}
{{- define "internalMtls.url" -}}
https://{{ include "internalMtls.name" . }}:8443
{{- end -}}

{{/* The internal mTLS certificate of a service, in the Secret `<service>-tls` unless `secretName` is
set. `usages`: `client auth` to call other services, `server auth` to accept their calls. */}}
{{- define "internalMtls.certificate" -}}
{{- $secretName := .secretName | default (printf "%s-tls" .service) -}}
apiVersion: cert-manager.io/v1
kind: Certificate
metadata:
  name: {{ $secretName }}
  namespace: {{ .root.Release.Namespace }}
spec:
  secretName: {{ $secretName }}
  dnsNames:
    - {{ include "internalMtls.name" (dict "service" .service "namespace" .root.Release.Namespace) }}
  usages:
    - digital signature
    {{- toYaml .usages | nindent 4 }}
  {{- toYaml .root.Values.global.internalMtlsCertificate | nindent 2 }}
{{- end -}}
