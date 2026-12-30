#!/bin/sh
set -eu
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES
here=$(CDPATH= cd "$(dirname "$0")" && pwd)
dir=$(mktemp -d "${TMPDIR:-/tmp}/rex-changes-demo.XXXXXXXX")/notifications
mkdir "$dir"
cd "$dir"
git init -q -b feature/notifications
git config user.name Demo
git config user.email demo@example.invalid
git config core.hooksPath /dev/null
git config commit.gpgSign false
mkdir -p src/settings src/components docs assets src/hooks locales
printf '{"title":"Notifications"}\n' > locales/en.json
printf 'export const delay = 1000\n' > src/hooks/useReminder.ts
printf 'export const channels = ["system"]\n' > src/settings/channels.ts
printf 'export const styles = {}\n' > src/components/Badge.tsx
printf 'export const oldAlert = true\n' > src/components/LegacyAlert.tsx
printf 'export const tint = "#4088dd"\nexport const radius = 6\n' > src/components/theme.ts
# Generate both revisions so the preview uses real Git hunks and line numbers.
write_notifications() {
  awk -v updated="$1" '
    BEGIN {
      print "export const notificationRules = {"
      print "  // Delivery preferences by event"
    }
    {
      printf "  %s: {\n", $1
      printf "    title: \"%s %s\",\n", $2, $3
      printf "    channel: \"%s\",\n", $4
      current = updated || $8 == "stable"
      printf "    sound: \"%s\",\n", current ? $5 : "default"
      printf "    delayMs: %d,\n", current ? $6 : 500
      if (current) {
        printf "    priority: \"%s\",\n", $7
        printf "    allowQuietHours: %s,\n", ($7 == "high" ? "true" : "false")
      } else print "    vibrate: true,"
      print "    enabled: true,"
      print "  },"
    }
    END { print "} as const" }
  ' > src/settings/notifications.ts <<'RULES'
directMessage New message chat ping 0 high
mention New mention chat chime 100 high
attachment Message attachment chat pop 300 low stable
audioMessage Voice message chat chime 100 normal stable
missedCall Missed call chat bell 0 high stable
threadReply Thread reply chat pop 250 normal
reaction New reaction chat tap 800 low
invitation Team invitation team bell 200 normal
memberJoined Member joined team tap 1000 low
taskAssigned Task assigned work pop 100 normal
taskDue Upcoming deadline work bell 0 high
reviewRequest Review requested work chime 300 normal
reviewApproved Review approved work ping 800 low
deployStarted Deployment started work tap 500 low stable
deployFinished Deployment finished work ding 300 normal stable
buildFailed Build failed system alert 0 high
buildPassed Build passed system tap 1200 low
reminder Calendar reminder calendar bell 0 high
meetingStarted Meeting started calendar chime 0 high
meetingMoved Meeting rescheduled calendar pop 100 normal
deviceConnected Device connected system tap 600 low
batteryLow Low battery system alert 0 high
deviceRemoved Device removed system tap 100 normal stable
updateReady Update available system pop 800 low stable
syncComplete Sync complete system tap 900 low
securityAlert Security alert account alarm 0 high
dailyDigest Daily digest summary chime 1500 low
RULES
}
write_notifications 0
printf 'Older copy\n' > docs/guide.md
printf '# 使用说明\n' > docs/说明.md
printf '# Notification demo\n\nSample project for the Changes panel.\n' > README.md
printf '{\n  "name": "notifications",\n  "private": true\n}\n' > package.json
printf 'export const defaultTimeout = 3000\n' > src/settings/defaults.ts
printf 'export const iconSize = 16\n' > src/components/Icon.tsx
printf 'export const tagHeight = 24\n' > src/components/Label.tsx
git add .
git commit -qm 'Initial'
# A second checkout with its own changes for trying the worktree picker.
git worktree add -q -b main ../notifications-main
printf 'export const defaultTimeout = 5000\n' > ../notifications-main/src/settings/defaults.ts
# Keep all five review states together under components.
git mv src/components/Label.tsx src/components/Tag.tsx
printf 'export const avatarSize = 32\n' > src/components/Avatar.tsx
printf '# 使用说明\n\n在设置中打开通知。\n' > docs/说明.md
printf 'export const tint = "#66baff"\nexport const radius = 8\n' > src/components/theme.ts
git add src/components/theme.ts
printf 'export const size = 16\n' >> src/components/theme.ts
git rm -q docs/guide.md
git rm -q src/components/LegacyAlert.tsx
printf 'export const styles = {\n  color: "white",\n  padding: 6,\n}\n' > src/components/Badge.tsx
printf 'export const delay = 2000\n' > src/hooks/useReminder.ts
printf 'export const channels = ["system", "chat"]\n' > src/settings/channels.ts
printf 'export const quietHours = [22, 7]\n' > src/settings/quietHours.ts
printf 'export const accent = "#66baff"\n' > assets/colors.ts
cp "$here/sounds.png" assets/sounds.png
cat > README.md <<'MARKDOWN'
# Notification sounds

Each alert has its own sound. Urgent
messages can bypass quiet hours.

## Delivery rules

| Event | Sound | Priority |
| --- | --- | --- |
| Direct message | Ping | High |
| Mention | Chime | High |
| Reaction | Tap | Low |

## Preview

[Open sound palette](assets/sounds.png)

[Review the rules](src/settings/notifications.ts)
MARKDOWN
write_notifications 1
printf 'export const sound = "default"\n' > src/settings/sound.ts
printf '%s\n' "$dir"
