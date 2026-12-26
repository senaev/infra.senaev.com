{{/* The internal mTLS certificate of a service, in the Secret `<service>-tls`. Its DNS name is what
`getMtlsName` of senaev-utils returns. `usages`: `client auth` to call other services, `server auth`
to accept their calls. */}}
{{- define "senaev-com.mtlsCertificate" -}}
apiVersion: cert-manager.io/v1
kind: Certificate
metadata:
  name: {{ .service }}-tls
  namespace: {{ .root.Release.Namespace }}
spec:
  secretName: {{ .service }}-tls
  dnsNames:
    - {{ .service }}.{{ .root.Release.Namespace }}.svc.cluster.local
  usages:
    - digital signature
    {{- toYaml .usages | nindent 4 }}
  {{- toYaml .root.Values.global.internalMtlsCertificate | nindent 2 }}
{{- end -}}
