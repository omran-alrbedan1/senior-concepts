export const ACTIONS = ['read', 'create', 'update', 'delete', 'manage'] as const;
export type Action = (typeof ACTIONS)[number];

export interface Permission {
  resource: string;
  actions: Action[];
}
