import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'in.ilovemeow.app',
  appName: 'I Love Meow',
  webDir: 'public',
  bundledWebRuntime: false,
  plugins: {
    App: {
      // Android back-button behavior will be wired to in-app navigation
      // after the first native project is generated.
    },
  },
};

export default config;
