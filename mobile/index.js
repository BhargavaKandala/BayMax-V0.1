import './global.css';
import { installBackgroundHandlers } from './src/services/alarmScheduler';
installBackgroundHandlers();
require('expo-router/entry');
