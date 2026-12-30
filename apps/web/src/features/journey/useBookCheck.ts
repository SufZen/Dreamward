import { useEffect, useRef, useState } from 'react';
import { useMe, type User } from '@/features/auth/useAuth';
import { api } from '@/lib/api';
import { useLang } from '@/lib/lang';

// Cookie sessions can change in a second tab while a draft is on screen.
export function useBookCheck() {
  const { data: me } = useMe();
  const owner = useRef(me?.id).current;
  const { lang } = useLang();
  const [checking, setChecking] = useState(false);
  const [issue, setIssue] = useState('');
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function check(onSwitch?: () => void) {
    setChecking(true);
    setIssue('');
    try {
      const { user } = await api.get<{ user: User }>('/auth/me');
      if (!mounted.current) return false;
      if (user.id === owner && me?.id === owner) return true;
      onSwitch?.();
      // Discard stale book views and reload with the current cookie. No sign-out.
      setTimeout(() => window.location.reload(), 0);
    } catch {
      setIssue(lang === 'he' ? 'לא הצלחנו לאמת את החשבון. אפשר לנסות שוב.' : 'Could not confirm your account. Try again.');
    } finally {
      setChecking(false);
    }
    return false;
  }
  return { owner, checking, issue, check };
}
