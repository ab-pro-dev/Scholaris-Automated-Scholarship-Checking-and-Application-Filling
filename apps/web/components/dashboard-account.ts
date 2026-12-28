'use client';

import { createContext } from 'react';
import type { StoredAuthUser } from '@/lib/auth-client';

export const DashboardAccount = createContext<StoredAuthUser | null>(null);
