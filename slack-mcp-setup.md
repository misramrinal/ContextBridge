# Slack MCP Server Setup & Testing Guide

## Prerequisites

- Node.js installed
- A Slack bot token (`xoxb-...`)
- Claude Code with MCP support

## Step 1: Install the Slack MCP Server

```bash
npm install -g @modelcontextprotocol/server-slack
```

## Step 2: Configure mcp.json

Edit `C:\Users\<username>\.claude\mcp.json`:

```json
{
  "mcpServers": {
    "slack": {
      "command": "C:\\Program Files\\nodejs\\node.exe",
      "args": ["C:\\Users\\<username>\\AppData\\Roaming\\npm\\node_modules\\@modelcontextprotocol\\server-slack\\dist\\index.js"],
      "env": {
        "SLACK_BOT_TOKEN": "xoxb-your-token-here",
        "SLACK_TEAM_ID": "T0BDN3DR4HL"
      }
    }
  }
}
```

> **Note:** Use the workspace team ID (starts with `T`), not the Enterprise Grid org ID (starts with `E`).

## Step 3: Find the Correct Team ID

Run `auth.test` to confirm which workspace and account the token belongs to:

```powershell
$token = "xoxb-your-token-here"
$response = Invoke-RestMethod -Uri "https://slack.com/api/auth.test" -Headers @{Authorization = "Bearer $token"} -Method Get
$response | ConvertTo-Json
```

The response will show:
- `user` — the Slack account username
- `team` — the workspace name
- `team_id` — use this as `SLACK_TEAM_ID` in mcp.json
- `enterprise_id` — the Enterprise Grid org ID (if applicable)

## Step 4: Restart Claude Code

After editing `mcp.json`, restart Claude Code for the changes to take effect.

## Step 5: List Available Channels

```powershell
$token = "xoxb-your-token-here"
$teamId = "T0BDN3DR4HL"
$response = Invoke-RestMethod -Uri "https://slack.com/api/conversations.list?team_id=$teamId&types=public_channel&exclude_archived=true&limit=200" -Headers @{Authorization = "Bearer $token"} -Method Get
$response.channels | Select-Object id, name | ConvertTo-Json
```

## Step 6: Join Channels (if bot is not a member)

The bot must join a channel before it can post messages:

```powershell
$token = "xoxb-your-token-here"
$channelId = "C0BD8MN03QX"  # replace with your channel ID
$response = Invoke-RestMethod -Uri "https://slack.com/api/conversations.join" -Headers @{Authorization = "Bearer $token"; "Content-Type" = "application/json"} -Method Post -Body "{`"channel`":`"$channelId`"}"
"Joined: $($response.ok)"
```

## Step 7: Send a Test Message

```powershell
$token = "xoxb-your-token-here"
$channelId = "C0BD8MN03QX"  # replace with your channel ID
$response = Invoke-RestMethod -Uri "https://slack.com/api/chat.postMessage" -Headers @{Authorization = "Bearer $token"; "Content-Type" = "application/json"} -Method Post -Body "{`"channel`":`"$channelId`",`"text`":`"hi`"}"
"Sent: $($response.ok)"
```

## Step 8: Send to All Channels

```powershell
$token = "xoxb-your-token-here"
$teamId = "T0BDN3DR4HL"

# Get all channels
$channels = (Invoke-RestMethod -Uri "https://slack.com/api/conversations.list?team_id=$teamId&types=public_channel&exclude_archived=true&limit=200" -Headers @{Authorization = "Bearer $token"} -Method Get).channels

foreach ($channel in $channels) {
    # Join channel
    Invoke-RestMethod -Uri "https://slack.com/api/conversations.join" -Headers @{Authorization = "Bearer $token"; "Content-Type" = "application/json"} -Method Post -Body "{`"channel`":`"$($channel.id)`"}" | Out-Null
    # Send message
    $r = Invoke-RestMethod -Uri "https://slack.com/api/chat.postMessage" -Headers @{Authorization = "Bearer $token"; "Content-Type" = "application/json"} -Method Post -Body "{`"channel`":`"$($channel.id)`",`"text`":`"hi`"}"
    "$($channel.name): $($r.ok)"
}
```

## Troubleshooting

| Error | Cause | Fix |
|---|---|---|
| `not_in_channel` | Bot hasn't joined the channel | Call `conversations.join` first |
| `invalid_auth` | Bad or expired token | Regenerate token from api.slack.com/apps |
| `channel_not_found` | Wrong channel ID or wrong team | Verify channel ID and `SLACK_TEAM_ID` |
| Channels from wrong workspace | Wrong `SLACK_TEAM_ID` | Run `auth.test` to get the correct team ID |

## Key ID Formats

| Prefix | Type | Example |
|---|---|---|
| `T...` | Workspace/Team ID | `T0BDN3DR4HL` |
| `E...` | Enterprise Grid Org ID | `E0BDHRBUHPV` |
| `C...` | Channel ID | `C0BD8MN03QX` |
| `U...` | User ID | `U0BDJ221NJF` |
| `B...` | Bot ID | `B0BDN9HUE22` |
