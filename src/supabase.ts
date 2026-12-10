import { createClient } from '@supabase/supabase-js'

// The project URL and the publishable key are public by design.
// Row-level security in the database limits each user to their households.
export const supabase = createClient(
  'https://ocbirniolwaoiycwpeic.supabase.co',
  'sb_publishable_9LTYUtSnr8dRW3hDqVlTWg_4r4VL9Wz',
)
