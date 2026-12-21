import { withMermaid } from 'vitepress-plugin-mermaid';

const repo = 'https://github.com/HasanGokce/react-native-locoray';

export default withMermaid({
  title: 'Locoray',
  description: 'Open-source background location for Expo and React Native',
  base: '/react-native-locoray/',
  lastUpdated: true,
  // Bun hoists these CommonJS packages to the workspace root, where Vite's dev server
  // does not pre-bundle them unless told to.
  vite: { optimizeDeps: { include: ['mermaid', 'fastdom', 'dayjs', '@braintree/sanitize-url', 'debug', 'cytoscape', 'cytoscape-cose-bilkent'] } },
  themeConfig: {
    nav: [
      { text: 'Guide', link: '/guide/what-is-locoray' },
      { text: 'Events', link: '/events/' },
      { text: 'API', link: '/api/lifecycle' },
      { text: 'Config', link: '/reference/config' },
    ],
    sidebar: [
      {
        "text": "Guide",
        "items": [
          {
            "text": "What is Locoray?",
            "link": "/guide/what-is-locoray"
          },
          {
            "text": "Installation",
            "link": "/guide/installation"
          },
          {
            "text": "Bare React Native",
            "link": "/guide/bare-react-native"
          },
          {
            "text": "Permissions",
            "link": "/guide/permissions"
          },
          {
            "text": "How it works",
            "link": "/guide/how-it-works"
          },
          {
            "text": "When the app is closed",
            "link": "/guide/closed-app"
          },
          {
            "text": "Migrating from Transistorsoft",
            "link": "/guide/migrating-from-transistorsoft"
          },
          {
            "text": "Roadmap",
            "link": "/guide/roadmap"
          }
        ]
      },
      {
        "text": "Events",
        "items": [
          {
            "text": "Overview",
            "link": "/events/"
          },
          {
            "text": "onLocation",
            "link": "/events/on-location"
          },
          {
            "text": "onMotionChange",
            "link": "/events/on-motion-change"
          },
          {
            "text": "onActivityChange",
            "link": "/events/on-activity-change"
          },
          {
            "text": "onProviderChange",
            "link": "/events/on-provider-change"
          },
          {
            "text": "onHeartbeat",
            "link": "/events/on-heartbeat"
          },
          {
            "text": "onGeofence",
            "link": "/events/on-geofence"
          },
          {
            "text": "onEnabledChange",
            "link": "/events/on-enabled-change"
          },
          {
            "text": "onPowerSaveChange",
            "link": "/events/on-power-save-change"
          }
        ]
      },
      {
        "text": "API",
        "items": [
          {
            "text": "Lifecycle",
            "link": "/api/lifecycle"
          },
          {
            "text": "Position",
            "link": "/api/position"
          },
          {
            "text": "Stored locations",
            "link": "/api/stored-locations"
          },
          {
            "text": "Odometer",
            "link": "/api/odometer"
          },
          {
            "text": "Geofences",
            "link": "/api/geofences"
          },
          {
            "text": "Device and permissions",
            "link": "/api/device"
          },
          {
            "text": "Background task",
            "link": "/api/background-task"
          }
        ]
      },
      {
        "text": "Reference",
        "items": [
          {
            "text": "Config",
            "link": "/reference/config"
          },
          {
            "text": "Location record",
            "link": "/reference/location"
          }
        ]
      }
    ],
    search: { provider: 'local' },
    socialLinks: [{ icon: 'github', link: repo }],
    editLink: { pattern: `${repo}/edit/main/site/:path` },
    footer: { message: 'Released under the MIT License.' },
  },
});
