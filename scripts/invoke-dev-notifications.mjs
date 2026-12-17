// Server-only Render entry point. No Supabase service credential or Expo token.
import { invokeDevNotifications } from './lib/dev-notification-invoker.mjs';
const result = await invokeDevNotifications(process.env);
console.log(JSON.stringify(result));
if (!result.ok) process.exitCode = 1;
