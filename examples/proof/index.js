// Background tasks must be defined before the app component is registered,
// so the OS can run them when it starts the app without UI.
import './src/tasks';

import { registerRootComponent } from 'expo';

import App from './App';

registerRootComponent(App);
