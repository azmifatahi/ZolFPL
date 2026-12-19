import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.zolfpl.app',
  appName: 'ZolFPL',
  webDir: 'dist',
  server: { androidScheme: 'https' },
  android: { allowMixedContent: false, adjustMarginsForEdgeToEdge: 'auto' },
  plugins: {
    LocalNotifications: { smallIcon: 'ic_stat_zolfpl', iconColor: '#1E6449' },
  },
};
export default config;
