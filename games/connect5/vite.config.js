import { makeConfig } from '@board/shared/vite.js';

export default makeConfig({
  id: 'connect5',
  title: 'Connect 5',
  tagline: 'Five in a row (gomoku) on a floating island',
  accent: '#3a7bb5',
  domain: 'bo3.maize.live',
  port: 5304
});
