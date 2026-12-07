---
id: VAL-037
title: Research Plan: MCP Ecosystem
category: Research
tags: research,mcp,plan
created: 2026-01-14
slug: research-plan-mcp-ecosystem
links: 1
status: validated
---

# Research Plan: MCP Ecosystem

Questions to answer before recommending which servers to connect.

## Primary questions
1. How many published servers are actively maintained (commit in last 90 days)?
2. What fraction require credentials versus local execution?
3. Which transports dominate: stdio, HTTP, or both?
4. What is the failure mode when a server is unavailable mid-task?

## Method
- Sample 60 servers from the public registry, stratified by category.
- Record transport, auth requirement, tool count, last commit, licence.
- Test 10 locally for handshake and tool invocation behaviour.

## Honest constraint
No conclusions are written here yet. Anything stated without the sample being collected would be
invented, and this note exists precisely so that does not happen.

Related: [[MCP Security Considerations]].
