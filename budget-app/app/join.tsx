// app/join.tsx
//
// "Join your partner's household". In a browser this is the page that explains how an invite
// is accepted. The iPhone and Android apps already have that place: the pending invites
// screen for someone signed in, and sign in for anyone else.
import React, { useEffect, useState } from 'react';
import { Redirect } from 'expo-router';
import WebJoin from '@/components/web/WebJoin';
import { findUserSession } from '@/utils/storage';
import { isWeb } from '@/utils/webLayout';

function JoinRedirect() {
  const [target, setTarget] = useState<'/pending-invites' | '/login' | null>(null);
  useEffect(() => {
    let live = true;
    void findUserSession().then((user) => {
      if (live) setTarget(user ? '/pending-invites' : '/login');
    });
    return () => {
      live = false;
    };
  }, []);
  return target ? <Redirect href={target} /> : null;
}

export default function JoinScreen() {
  return isWeb ? <WebJoin /> : <JoinRedirect />;
}
