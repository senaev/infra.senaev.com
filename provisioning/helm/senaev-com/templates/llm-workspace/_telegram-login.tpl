{{/* LLM workspace Telegram login: one bot that logs in Claude Code, its MCP servers and Codex,
and warns before a login expires. It has the bot token, so it runs apart from the agents, which
have no approvals. It mounts the login folder of each enabled agent; the pods share these host
folders through the workspace node selector. One process reads the updates of the bot. */}}
{{- define "senaev-com.llmWorkspace.telegramLogin" -}}
{{- if or .Values.claudeCode.enabled .Values.codex.enabled }}
{{- $secretName := printf "%s-llm-workspace-telegram-login-env" .Values.name }}
{{- $keys := list .Values.telegramLogin.tokenVaultKey .Values.telegramLogin.userVaultKey }}
{{ include "senaev-com.llmWorkspace.componentSecret" (dict "name" $secretName "namespace" .Release.Namespace "keys" $keys) }}
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ printf "%s-llm-workspace-telegram-login" .Values.name }}
  namespace: {{ .Release.Namespace }}
spec:
  replicas: 1
  # Telegram gives the updates of a bot to one reader at a time.
  strategy:
    type: Recreate
  selector:
    matchLabels:
      app: {{ printf "%s-llm-workspace-telegram-login" .Values.name }}
  template:
    metadata:
      labels:
        app: {{ printf "%s-llm-workspace-telegram-login" .Values.name }}
        vps: {{ .Values.vps }}
        tags.datadoghq.com/service: llm-workspace-telegram-login
        tags.datadoghq.com/env: prod
        tags.datadoghq.com/version: latest
      annotations:
        secret.reloader.stakater.com/reload: {{ $secretName | quote }}
    spec:
{{ include "senaev-com.llmWorkspace.podAccess" . | indent 6 }}
      nodeSelector:
        vps: {{ .Values.vps }}
      containers:
        - name: telegram-login
          image: ghcr.io/senaev/llm-workspace-telegram-login:latest
          imagePullPolicy: Always
          securityContext:
{{ include "senaev-com.llmWorkspace.containerAccess" . | indent 12 }}
          resources:
            requests:
              memory: 128Mi
          env:
            - name: TELEGRAM_BOT_TOKEN
              valueFrom:
                secretKeyRef:
                  name: {{ $secretName }}
                  key: {{ .Values.telegramLogin.tokenVaultKey }}
            - name: TELEGRAM_USER_ID
              valueFrom:
                secretKeyRef:
                  name: {{ $secretName }}
                  key: {{ .Values.telegramLogin.userVaultKey }}
            # /claude_auth and /claude_mcp, with the HOME of the claude-code container.
            - name: CLAUDE_CODE_ENABLED
              value: {{ .Values.claudeCode.enabled | quote }}
{{- if .Values.codex.enabled }}
            # /codex_auth and /codex_pair: `codex` uses the login folder of the codex container.
            - name: CODEX_HOME
              value: /home/codex/.codex
{{- end }}
          volumeMounts:
{{- if .Values.claudeCode.enabled }}
            - name: claude-code-data
              mountPath: /home/claude
{{- end }}
{{- if .Values.codex.enabled }}
            - name: codex-data
              mountPath: /home/codex
{{- if .Values.codex.remoteControl }}
            # The control socket of the Codex daemon, for /codex_pair (see _codex.tpl).
            - name: codex-daemon-socket
              mountPath: /tmp/codex-daemon-{{ include "senaev-com.llmWorkspace.uid" . }}
{{- end }}
{{- end }}
      volumes:
{{- if .Values.claudeCode.enabled }}
        # The HOME of the claude-code container (_claude-code.tpl): the login and the MCP tokens.
        - name: claude-code-data
          hostPath:
            path: {{ include "senaev-com.llmWorkspace.hostPath" (dict "context" . "folder" "claude-code") }}
            type: DirectoryOrCreate
{{- end }}
{{- if .Values.codex.enabled }}
        # The HOME of the codex container (_codex.tpl), for the Codex login only.
        - name: codex-data
          hostPath:
            path: {{ include "senaev-com.llmWorkspace.hostPath" (dict "context" . "folder" "codex") }}
            type: DirectoryOrCreate
{{- if .Values.codex.remoteControl }}
        - name: codex-daemon-socket
          hostPath:
            path: {{ include "senaev-com.llmWorkspace.hostPath" (dict "context" . "folder" "codex-daemon-socket") }}
            type: DirectoryOrCreate
{{- end }}
{{- end }}
---
# Long polling of Telegram and the logins make outbound connections only: no ingress.
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: {{ printf "%s-llm-workspace-telegram-login" .Values.name }}
  namespace: {{ .Release.Namespace }}
spec:
  podSelector:
    matchLabels:
      app: {{ printf "%s-llm-workspace-telegram-login" .Values.name }}
  policyTypes: [Ingress, Egress]
{{ include "senaev-com.llmWorkspace.egress" . }}
{{- end }}
{{- end -}}
