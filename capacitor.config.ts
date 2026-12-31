import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'in.ilovemeow.app',
  appName: 'I Love Meow',
  webDir: 'public',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#FFF8F0',
    allowMixedContent: false,
  },
  plugins: {
    // Keep global fetch/XHR patching off so Cloudinary FormData uploads
    // keep native XHR upload progress. Meow.api() invokes CapacitorHttp.request()
    // directly on native Android to talk to https://www.ilovemeow.in cleanly.
    CapacitorHttp: {
      enabled: false,
    },
    SystemBars: {
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
    },
  },
};

export default config;
