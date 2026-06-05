export interface Profile {
  id: string;
  email: string;
  display_name: string;
  avatar_url: string;
}

export interface GroupMember {
  group_id: string;
  user_id: string;
  profiles?: Profile;
}

export interface Expense {
  id: string;
  group_id: string;
  description: string;
  amount: number;
  paid_by: string;
  created_by: string;
  created_at: string;
  date: string;
  expense_splits?: ExpenseSplit[];
}

export interface ExpenseSplit {
  id: string;
  expense_id: string;
  user_id: string;
  amount: number;
}

export interface Settlement {
  id: string;
  group_id: string;
  payer_id: string;
  payee_id: string;
  amount: number;
  created_by: string;
  created_at: string;
  date: string;
}

export interface MemberBalance {
  userId: string;
  displayName: string;
  email: string;
  avatarUrl: string;
  paid: number;
  owed: number;
  settlementsPaid: number;
  settlementsReceived: number;
  netBalance: number;
}

export interface Debt {
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  amount: number;
}

/**
 * Calculates net balances for all members in a group.
 */
export function calculateBalances(
  members: Profile[],
  expenses: Expense[],
  settlements: Settlement[]
): Record<string, MemberBalance> {
  const balances: Record<string, MemberBalance> = {};

  // Initialize balances for all members
  members.forEach((member) => {
    balances[member.id] = {
      userId: member.id,
      displayName: member.display_name || member.email.split('@')[0],
      email: member.email,
      avatarUrl: member.avatar_url,
      paid: 0,
      owed: 0,
      settlementsPaid: 0,
      settlementsReceived: 0,
      netBalance: 0,
    };
  });

  // Calculate expenses paid and splits owed
  expenses.forEach((expense) => {
    const payerId = expense.paid_by;
    const splits = expense.expense_splits || [];

    // Add paid amount to payer's record if they are a group member
    if (balances[payerId]) {
      balances[payerId].paid += Number(expense.amount);
    }

    // Add owed amount to each split user
    splits.forEach((split) => {
      const debtorId = split.user_id;
      if (balances[debtorId]) {
        balances[debtorId].owed += Number(split.amount);
      }
    });
  });

  // Calculate settlements
  settlements.forEach((settlement) => {
    const payerId = settlement.payer_id;
    const payeeId = settlement.payee_id;

    if (balances[payerId]) {
      balances[payerId].settlementsPaid += Number(settlement.amount);
    }
    if (balances[payeeId]) {
      balances[payeeId].settlementsReceived += Number(settlement.amount);
    }
  });

  // Compute net balance: (Paid - Owed) + (SettlementsPaid - SettlementsReceived)
  Object.keys(balances).forEach((userId) => {
    const b = balances[userId];
    b.netBalance = (b.paid - b.owed) + (b.settlementsPaid - b.settlementsReceived);
  });

  return balances;
}

/**
 * Greedily resolves debts to find the minimum number of settlements required.
 */
export function simplifyDebts(
  memberBalances: Record<string, MemberBalance>
): Debt[] {
  // Extract members with non-zero balances
  const participants = Object.values(memberBalances).map((b) => ({
    id: b.userId,
    name: b.displayName,
    netBalance: b.netBalance,
  }));

  const debtors = participants
    .filter((p) => p.netBalance < -0.01)
    .sort((a, b) => a.netBalance - b.netBalance); // Most negative first

  const creditors = participants
    .filter((p) => p.netBalance > 0.01)
    .sort((a, b) => b.netBalance - a.netBalance); // Most positive first

  const debts: Debt[] = [];
  let dIdx = 0;
  let cIdx = 0;

  // Clone balances for tracking remaining amounts
  const debtorBalances = debtors.map((d) => ({ ...d }));
  const creditorBalances = creditors.map((c) => ({ ...c }));

  while (dIdx < debtorBalances.length && cIdx < creditorBalances.length) {
    const debtor = debtorBalances[dIdx];
    const creditor = creditorBalances[cIdx];

    const oweAmt = -debtor.netBalance;
    const owedAmt = creditor.netBalance;

    const settleAmt = Math.min(oweAmt, owedAmt);
    
    // Format to 2 decimal places to prevent float errors
    const roundedAmt = Math.round(settleAmt * 100) / 100;

    if (roundedAmt > 0) {
      debts.push({
        fromId: debtor.id,
        fromName: debtor.name,
        toId: creditor.id,
        toName: creditor.name,
        amount: roundedAmt,
      });
    }

    // Update balances
    debtor.netBalance += settleAmt;
    creditor.netBalance -= settleAmt;

    if (Math.abs(debtor.netBalance) < 0.01) {
      dIdx++;
    }
    if (Math.abs(creditor.netBalance) < 0.01) {
      cIdx++;
    }
  }

  return debts;
}
