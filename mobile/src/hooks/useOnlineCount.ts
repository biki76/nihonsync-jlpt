import { useEffect, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

export function useOnlineCount(userId?: string | null): number {
  const [onlineCount, setOnlineCount] = useState(1);

  useEffect(() => {
    let active = true;
    let channel: RealtimeChannel | null = null;

    (async () => {
      const existing = supabase
        .getChannels()
        .filter((c) => c.topic === 'realtime:nihonsync-online-presence');
      for (const c of existing) {
        await supabase.removeChannel(c);
      }
      if (!active) return;

      const presenceKey = userId ?? `guest-${Math.random().toString(36).slice(2, 10)}`;
      channel = supabase.channel('nihonsync-online-presence', {
        config: { presence: { key: presenceKey } },
      });

      channel
        .on('presence', { event: 'sync' }, () => {
          if (!active || !channel) return;
          const state = channel.presenceState();
          setOnlineCount(Math.max(1, Object.keys(state).length));
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED' && active && channel) {
            await channel.track({ online_at: new Date().toISOString() });
          }
        });
    })();

    return () => {
      active = false;
      if (channel) {
        void supabase.removeChannel(channel);
      }
    };
  }, [userId]);

  return onlineCount;
}
