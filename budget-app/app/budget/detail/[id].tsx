// app/budget/detail/[id].tsx
//
// A budget's own page. It exists in the web app; on a phone the budget opens in its edit screen.
import React from 'react';
import { Redirect, useLocalSearchParams, type Href } from 'expo-router';
import WebBudgetDetail from '@/components/web/WebBudgetDetail';
import { isWeb } from '@/utils/webLayout';

export default function BudgetDetail() {
  const params = useLocalSearchParams<{ id: string; month?: string }>();
  const id = String(params.id || '');
  if (!isWeb) return <Redirect href={{ pathname: '/budget/edit/[id]', params: { id } } as unknown as Href} />;
  return <WebBudgetDetail budgetId={id} month={params.month} />;
}
