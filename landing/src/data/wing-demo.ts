export type ProviderId = 'opencode' | 'codex' | 'claude';

export type Block =
  | { kind: 'paragraph'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'slider' };

export type ChatMessage =
  | { role: 'user'; text: string }
  | { role: 'assistant'; blocks: Block[] };

export type FollowUp = {
  id: string;
  label: string;
  user: string;
  blocks: Block[];
};

export type DemoChat = {
  id: string;
  title: string;
  provider: string;
  providerId: ProviderId;
  initial: ChatMessage[];
  followups: FollowUp[];
  slider?: {
    min: number;
    max: number;
    step: number;
    initial: number;
    minutesSavedPerRun: number;
    daysPerMonth: number;
  };
};

export const wingDemoChats: DemoChat[] = [
  {
    id: 'vps',
    title: 'VPS disk space',
    provider: 'OpenCode',
    providerId: 'opencode',
    initial: [
      {
        role: 'user',
        text: 'How much free space is left on the VPS?',
      },
      {
        role: 'assistant',
        blocks: [
          { kind: 'paragraph', text: 'Here is what `df -h` reports on the VPS:' },
          {
            kind: 'code',
            text: [
              '$ df -h',
              'Filesystem Size Used Avail Use% Mounted on',
              '/dev/vda1   79G  58G   17G  78% /',
              '/dev/vdb1  196G 142G   45G  76% /var/lib/docker',
              'tmpfs      3.9G 1.2M  3.9G   1% /run',
            ].join('\n'),
          },
          {
            kind: 'paragraph',
            text: 'Root has **17G available** and the Docker volume has **45G available**. For the root filesystem alone:',
          },
          {
            kind: 'code',
            text: [
              '$ df -h /',
              'Filesystem Size Used Avail Use% Mounted on',
              '/dev/vda1   79G  58G   17G  78% /',
            ].join('\n'),
          },
          {
            kind: 'paragraph',
            text: 'So the VPS has **17G free** on `/`, plus 45G on the Docker volume.',
          },
        ],
      },
    ],
    followups: [
      {
        id: 'usage',
        label: 'What’s using `/`?',
        user: 'What’s using the space on `/`?',
        blocks: [
          {
            kind: 'paragraph',
            text: 'The largest directories on `/` from a read-only scan:',
          },
          {
            kind: 'code',
            text: [
              '$ sudo du -xh --max-depth=1 / | sort -h | tail -4',
              '96G      /var/lib/docker',
              '12G      /var/log',
              '7.4G     /usr',
              '4.1G     /home',
            ].join('\n'),
          },
          {
            kind: 'paragraph',
            text: 'Docker and logs account for most of the 58G in use. `journalctl --vacuum-time=7d` can trim old logs.',
          },
        ],
      },
      {
        id: 'docker',
        label: 'Clean up Docker',
        user: 'Can I clean up Docker to free space?',
        blocks: [
          {
            kind: 'paragraph',
            text: 'Docker reports about **38G reclaimable** right now:',
          },
          {
            kind: 'code',
            text: [
              '$ docker system df',
              'TYPE        TOTAL ACTIVE    SIZE RECLAIMABLE',
              'Images         38     14  61.2GB      36.4GB',
              'Volumes         9      4   2.6GB       1.2GB',
              'Build Cache   112      0   4.1GB       4.1GB',
            ].join('\n'),
          },
          {
            kind: 'paragraph',
            text: '`docker system prune -af --volumes` would free roughly 38G, but it removes stopped containers, unused images, networks, and volumes. Check what you need first.',
          },
        ],
      },
      {
        id: 'inodes',
        label: 'Check inodes',
        user: 'Check inode usage on `/`.',
        blocks: [
          {
            kind: 'paragraph',
            text: '`df -i /` shows plenty of inodes left:',
          },
          {
            kind: 'code',
            text: [
              '$ df -i /',
              'Filesystem  Inodes  IUsed   IFree IUse% Mounted on',
              '/dev/vda1  5242880 210416 5032464    5% /',
            ].join('\n'),
          },
          {
            kind: 'paragraph',
            text: 'Only **5%** of inodes are used, so disk space is the tight resource, not file count.',
          },
        ],
      },
    ],
  },
  {
    id: 'ci',
    title: 'CI cache savings',
    provider: 'Codex',
    providerId: 'codex',
    slider: {
      min: 10,
      max: 120,
      step: 5,
      initial: 40,
      minutesSavedPerRun: 6,
      daysPerMonth: 30,
    },
    initial: [
      {
        role: 'user',
        text: 'How much CI time would caching save each month?',
      },
      {
        role: 'assistant',
        blocks: [
          {
            kind: 'paragraph',
            text: 'Caching saves **6 minutes** per run. At 40 runs a day over 30 days:',
          },
          { kind: 'slider' },
          {
            kind: 'paragraph',
            text: 'Assumes every cached run saves all 6 minutes.',
          },
        ],
      },
    ],
    followups: [
      {
        id: 'twenty',
        label: 'Only 20 runs/day?',
        user: 'What if CI only runs 20 times a day?',
        blocks: [
          {
            kind: 'paragraph',
            text: 'At 20 runs a day, caching saves **60 hours** (3,600 minutes) per month: 20 × 6 minutes × 30 days.',
          },
          {
            kind: 'paragraph',
            text: 'Drag the slider above to 20 to see the same numbers.',
          },
        ],
      },
      {
        id: 'workdays',
        label: 'How many workdays?',
        user: 'How many workdays is that?',
        blocks: [
          {
            kind: 'paragraph',
            text: '120 hours is **15 eight-hour workdays** saved every month at 40 runs a day.',
          },
        ],
      },
      {
        id: 'weekdays',
        label: 'Weekdays only?',
        user: 'What about weekdays only?',
        blocks: [
          {
            kind: 'paragraph',
            text: 'For a 22-workday month, 40 runs a day saves **88 hours** (5,280 minutes): 40 × 6 minutes × 22 days.',
          },
          {
            kind: 'paragraph',
            text: 'The slider uses a 30-day month, which is why it shows 120 hours.',
          },
        ],
      },
    ],
  },
  {
    id: 'release',
    title: 'Release checklist',
    provider: 'Claude Code',
    providerId: 'claude',
    initial: [
      {
        role: 'user',
        text: 'Draft a short release checklist for Wing 0.1.0.',
      },
      {
        role: 'assistant',
        blocks: [
          {
            kind: 'paragraph',
            text: 'Here is a short checklist for the macOS source release:',
          },
          {
            kind: 'list',
            items: [
              'Freeze schema changes and tag `v0.1.0`.',
              'Build from a clean checkout with `npm ci`.',
              'Smoke-test launch, chat restore, and export.',
              'Write rollback steps before publishing.',
            ],
          },
          {
            kind: 'paragraph',
            text: 'Keep the public notes focused on what changed and how to build from source.',
          },
        ],
      },
    ],
    followups: [
      {
        id: 'rollback',
        label: 'Add rollback steps',
        user: 'Add rollback steps to the checklist.',
        blocks: [
          {
            kind: 'paragraph',
            text: 'Add these before publishing:',
          },
          {
            kind: 'list',
            items: [
              'Keep the previous signed build and its checksum.',
              'Back up the local workspace before migrating data.',
              'If launch fails, remove the new build and restore the backup.',
            ],
          },
        ],
      },
      {
        id: 'smoke',
        label: 'What to smoke-test?',
        user: 'What should the smoke test cover?',
        blocks: [
          {
            kind: 'paragraph',
            text: 'Cover the paths most likely to break in a source build:',
          },
          {
            kind: 'list',
            items: [
              'Launch the app and open an existing workspace.',
              'Send a message to a connected CLI and restore the chat.',
              'Change the theme and accent, then reopen the window.',
              'Export memory and confirm the file opens.',
            ],
          },
        ],
      },
      {
        id: 'shorten',
        label: 'Shorten it',
        user: 'Can you shorten it?',
        blocks: [
          {
            kind: 'paragraph',
            text: 'Five-line version:',
          },
          {
            kind: 'list',
            items: [
              'Tag `v0.1.0` after the schema freeze.',
              'Run `npm ci` and `npm run tauri dev` from a clean checkout.',
              'Smoke-test launch, chat restore, and export.',
              'Record rollback steps.',
              'Publish the source notes.',
            ],
          },
        ],
      },
    ],
  },
];

export const initialWingChat = wingDemoChats[0];
