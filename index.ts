// Defines the Android background EOD-sync task at module scope (must run
// before anything else so headless wake-ups find it). No-op on web.
import './src/scheduler/eod';

import { registerRootComponent } from 'expo';

import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
