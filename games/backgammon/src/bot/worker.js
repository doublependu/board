import { serve } from '@board/shared/bots/serve.js';
import { createBrain } from './brain.js';

serve(createBrain());
