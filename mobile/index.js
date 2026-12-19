// Wejście aplikacji: najpierw zgłaszanie awarii (łapie też błędy przy starcie), potem kolory (paleta musi być nałożona,
// zanim ekrany utworzą style), na końcu Expo Router.
import './src/crash-reports';
import './src/theme-boot';
import 'expo-router/entry';
