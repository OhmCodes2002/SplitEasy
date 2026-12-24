import { z } from 'zod';
import type { SplitType } from './split.js';

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().email('Invalid email address').toLowerCase(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Invalid email address').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});

export const createGroupSchema = z.object({
  name: z.string().trim().min(1, 'Group name is required').max(100),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .length(3, 'Currency must be a 3-letter ISO code')
    .default('INR'),
});

export const updateGroupSchema = z.object({
  name: z.string().trim().min(1, 'Group name is required').max(100),
});

export const addGroupMemberSchema = z.object({
  email: z.string().trim().email('Invalid email address').toLowerCase(),
});

export const splitTypeSchema = z.enum(['EQUAL', 'EXACT', 'PERCENTAGE', 'SHARES']);

export const EXPENSE_CATEGORIES = [
  'General',
  'Food & Drink',
  'Groceries',
  'Transport',
  'Accommodation',
  'Rent & Utilities',
  'Entertainment',
  'Shopping',
  'Other',
] as const;

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format')
  .refine((val) => {
    const parsed = new Date(`${val}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === val;
  }, 'Invalid calendar date');

export const splitItemSchema = z.object({
  userId: z.string().uuid(),
  value: z.number().finite().optional(),
});

export const createExpenseSchema = z.object({
  description: z.string().trim().min(1, 'Description is required').max(200),
  amountMinor: z.number().int().positive('Amount must be positive'),
  paidBy: z.string().uuid(),
  splitType: splitTypeSchema,
  splits: z.array(splitItemSchema).min(1, 'At least one participant is required'),
  expenseDate: isoDateSchema,
  category: z.string().trim().max(50).nullable().optional(),
});

export const updateExpenseSchema = createExpenseSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update an expense',
  });

export const listExpensesQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  category: z.string().trim().min(1).max(50).optional(),
  paidBy: z.string().uuid().optional(),
  search: z.string().trim().min(1).max(100).optional(),
});

export const listActivityQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createSettlementSchema = z
  .object({
    fromUser: z.string().uuid(),
    toUser: z.string().uuid(),
    amountMinor: z.number().int().positive('Settlement amount must be positive'),
    note: z.string().trim().max(200).nullable().optional(),
  })
  .refine((data) => data.fromUser !== data.toUser, {
    message: 'Payer and recipient must be different users',
    path: ['toUser'],
  });

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type CreateGroupInput = z.infer<typeof createGroupSchema>;
export type CreateGroupFormInput = z.input<typeof createGroupSchema>;
export type UpdateGroupInput = z.infer<typeof updateGroupSchema>;
export type AddGroupMemberInput = z.infer<typeof addGroupMemberSchema>;
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export type UpdateExpenseInput = z.infer<typeof updateExpenseSchema>;
export type ListExpensesQuery = z.infer<typeof listExpensesQuerySchema>;
export type ListActivityQuery = z.infer<typeof listActivityQuerySchema>;
export type CreateSettlementInput = z.infer<typeof createSettlementSchema>;

export type GroupRoleType = 'OWNER' | 'MEMBER';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface AuthResponse {
  accessToken: string;
  user: AuthUser;
}

export interface MeResponse {
  user: AuthUser;
  summary: {
    totalOwedMinor: number;
    totalOweMinor: number;
    netBalanceMinor: number;
  };
}

export interface GroupSummary {
  id: string;
  name: string;
  currency: string;
  createdBy: string;
  createdAt: string;
  role: GroupRoleType;
  memberCount: number;
  myNetBalanceMinor: number;
}

export interface GroupMemberDetail {
  userId: string;
  name: string;
  email: string;
  role: GroupRoleType;
  joinedAt: string;
  netBalanceMinor: number;
}

export interface GroupDetail {
  id: string;
  name: string;
  currency: string;
  createdBy: string;
  createdAt: string;
  archivedAt: string | null;
  myRole: GroupRoleType;
  myNetBalanceMinor: number;
  members: GroupMemberDetail[];
}

export interface GroupInviteResponse {
  token: string;
  expiresAt: string;
}

export interface AcceptInviteResponse {
  groupId: string;
  groupName: string;
  alreadyMember: boolean;
}

export interface ExpenseSplitDetail {
  userId: string;
  name: string;
  email: string;
  owedMinor: number;
  inputValue: number | null;
}

export interface ExpenseDetail {
  id: string;
  groupId: string;
  description: string;
  amountMinor: number;
  currency: string;
  paidBy: {
    userId: string;
    name: string;
    email: string;
  };
  createdBy: {
    userId: string;
    name: string;
  };
  splitType: SplitType;
  expenseDate: string;
  category: string | null;
  createdAt: string;
  splits: ExpenseSplitDetail[];
}

export interface ExpenseListResponse {
  expenses: ExpenseDetail[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasMore: boolean;
  };
}

export interface MemberBalanceItem {
  userId: string;
  name: string;
  email: string;
  role: GroupRoleType;
  netBalanceMinor: number;
}

export interface SuggestedSettlement {
  fromUser: {
    userId: string;
    name: string;
    email: string;
  };
  toUser: {
    userId: string;
    name: string;
    email: string;
  };
  amountMinor: number;
}

export interface GroupBalancesResponse {
  groupId: string;
  currency: string;
  balances: MemberBalanceItem[];
  suggestions: SuggestedSettlement[];
}

export interface SettlementDetail {
  id: string;
  groupId: string;
  currency: string;
  fromUser: {
    userId: string;
    name: string;
    email: string;
  };
  toUser: {
    userId: string;
    name: string;
    email: string;
  };
  amountMinor: number;
  note: string | null;
  createdAt: string;
}

export interface SettlementListResponse {
  settlements: SettlementDetail[];
}

export interface ActivityItem {
  id: string;
  groupId: string;
  currency: string;
  actor: {
    userId: string;
    name: string;
    email: string;
  };
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface ActivityListResponse {
  activities: ActivityItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasMore: boolean;
  };
}
