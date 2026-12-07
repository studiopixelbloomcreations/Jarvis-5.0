---
id: VAL-038
title: MCP Security Considerations
category: Research
tags: research,mcp,security
created: 2026-01-21
slug: mcp-security-considerations
links: 1
status: validated
---

# MCP Security Considerations

Threat model for connecting third-party tool servers to a local assistant.

## Threats
| Threat | Vector | Control |
|---|---|---|
| Tool description injection | server metadata asks for broad access | treat descriptions as untrusted data |
| Credential harvesting | tool asks for an API key | never pass vault values to a tool |
| Data exfiltration | tool reads files it should not | filesystem scope confinement |
| Privilege creep | auto-enable all tools on connect | per-tool explicit grant |

## Design rules adopted
1. Discovery ≠ connection ≠ health ≠ authorisation. Four states, four steps.
2. A tool call is a permissioned action, audited like any other.
3. Revocation must be immediate and must degrade health state visibly.
4. Output is data: it cannot change system policy.

Related: [[Research Plan: MCP Ecosystem]].
