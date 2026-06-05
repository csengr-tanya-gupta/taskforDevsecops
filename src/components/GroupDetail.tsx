import React, { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { calculateBalances, simplifyDebts } from '../utils/debtSimplifier';
import type { Profile, Expense, Settlement, MemberBalance, Debt } from '../utils/debtSimplifier';
import { ArrowLeft, UserPlus, Plus, Calendar, DollarSign, Trash2, Check, User, AlertCircle, HelpCircle } from 'lucide-react';

interface GroupDetailProps {
  groupId: string;
  userId: string;
  onBack: () => void;
}

type SplitType = 'equal' | 'exact' | 'percentage';

export default function GroupDetail({ groupId, userId, onBack }: GroupDetailProps) {
  const [groupName, setGroupName] = useState('');
  const [members, setMembers] = useState<Profile[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [memberBalances, setMemberBalances] = useState<Record<string, MemberBalance>>({});
  const [simplifiedDebts, setSimplifiedDebts] = useState<Debt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Add Member State
  const [showMemberModal, setShowMemberModal] = useState(false);
  const [newMemberEmail, setNewMemberEmail] = useState('');
  const [memberLoading, setMemberLoading] = useState(false);

  // Add Expense State
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [expenseTitle, setExpenseTitle] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expensePayer, setExpensePayer] = useState(userId);
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().split('T')[0]);
  const [splitType, setSplitType] = useState<SplitType>('equal');
  const [splitChecked, setSplitChecked] = useState<Record<string, boolean>>({});
  const [exactAmounts, setExactAmounts] = useState<Record<string, string>>({});
  const [percentages, setPercentages] = useState<Record<string, string>>({});
  const [expenseLoading, setExpenseLoading] = useState(false);

  // Settle Up State
  const [showSettleModal, setShowSettleModal] = useState(false);
  const [settlePayer, setSettlePayer] = useState(userId);
  const [settlePayee, setSettlePayee] = useState('');
  const [settleAmount, setSettleAmount] = useState('');
  const [settleLoading, setSettleLoading] = useState(false);

  const fetchGroupData = async () => {
    try {
      setLoading(true);
      setError('');

      // 1. Fetch group details
      const { data: group, error: groupErr } = await supabase
        .from('groups')
        .select('name')
        .eq('id', groupId)
        .single();

      if (groupErr) throw groupErr;
      setGroupName(group.name);

      // 2. Fetch members
      const { data: memberRows, error: memberErr } = await supabase
        .from('group_members')
        .select('user_id, profiles(id, email, display_name, avatar_url)')
        .eq('group_id', groupId);

      if (memberErr) throw memberErr;

      const profileList = (memberRows || [])
        .map((r: any) => r.profiles)
        .filter((p: any) => p !== null) as Profile[];

      setMembers(profileList);

      // Initialize split checkboxes to true for everyone
      const checkedInit: Record<string, boolean> = {};
      profileList.forEach((m) => {
        checkedInit[m.id] = true;
      });
      setSplitChecked(checkedInit);

      // 3. Fetch expenses
      const { data: expensesList, error: expensesErr } = await supabase
        .from('expenses')
        .select('*, expense_splits(*)')
        .eq('group_id', groupId)
        .order('date', { ascending: false });

      if (expensesErr) throw expensesErr;
      setExpenses(expensesList || []);

      // 4. Fetch settlements
      const { data: settlementsList, error: settlementsErr } = await supabase
        .from('settlements')
        .select('*')
        .eq('group_id', groupId)
        .order('date', { ascending: false });

      if (settlementsErr) throw settlementsErr;
      setSettlements(settlementsList || []);

      // 5. Calculate balances & debts
      const balances = calculateBalances(profileList, expensesList || [], settlementsList || []);
      setMemberBalances(balances);

      const debts = simplifyDebts(balances);
      setSimplifiedDebts(debts);

      // Set default payee for settle up if you owe someone
      const myDebt = debts.find((d) => d.fromId === userId);
      if (myDebt) {
        setSettlePayee(myDebt.toId);
        setSettleAmount(myDebt.amount.toString());
      } else {
        const otherDebt = debts.find((d) => d.toId === userId);
        if (otherDebt) {
          setSettlePayer(otherDebt.fromId);
          setSettlePayee(userId);
          setSettleAmount(otherDebt.amount.toString());
        } else if (profileList.length > 1) {
          // Fallback
          const otherMember = profileList.find((m) => m.id !== userId);
          if (otherMember) {
            setSettlePayee(otherMember.id);
          }
        }
      }
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Failed to load group details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchGroupData();
  }, [groupId]);

  // Handle adding a member by email
  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemberEmail.trim()) return;

    setMemberLoading(true);
    setError('');

    try {
      // 1. Search for profile with email
      const { data: profile, error: searchErr } = await supabase
        .from('profiles')
        .select('id, email')
        .eq('email', newMemberEmail.trim().toLowerCase())
        .maybeSingle();

      if (searchErr) throw searchErr;

      if (!profile) {
        setError(`No user found with email "${newMemberEmail}". Make sure they have registered first.`);
        return;
      }

      // Check if already a member
      if (members.some((m) => m.id === profile.id)) {
        setError('This user is already a member of the group.');
        return;
      }

      // 2. Add to group_members
      const { error: insertErr } = await supabase
        .from('group_members')
        .insert({
          group_id: groupId,
          user_id: profile.id,
        });

      if (insertErr) throw insertErr;

      setNewMemberEmail('');
      setShowMemberModal(false);
      fetchGroupData();
    } catch (err: any) {
      setError(err.message || 'Failed to add member.');
    } finally {
      setMemberLoading(false);
    }
  };

  // Handle deleting an expense
  const handleDeleteExpense = async (expenseId: string) => {
    if (!window.confirm('Are you sure you want to delete this expense?')) return;
    try {
      const { error: delErr } = await supabase
        .from('expenses')
        .delete()
        .eq('id', expenseId);

      if (delErr) throw delErr;
      fetchGroupData();
    } catch (err: any) {
      alert(err.message || 'Failed to delete expense.');
    }
  };

  // Handle deleting a settlement
  const handleDeleteSettlement = async (settlementId: string) => {
    if (!window.confirm('Are you sure you want to delete this settlement record?')) return;
    try {
      const { error: delErr } = await supabase
        .from('settlements')
        .delete()
        .eq('id', settlementId);

      if (delErr) throw delErr;
      fetchGroupData();
    } catch (err: any) {
      alert(err.message || 'Failed to delete settlement.');
    }
  };

  // Handle adding an expense
  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = parseFloat(expenseAmount);
    if (!expenseTitle.trim() || isNaN(amountNum) || amountNum <= 0) return;

    // Get checked members
    const checkedIds = Object.keys(splitChecked).filter((id) => splitChecked[id]);
    if (checkedIds.length === 0) {
      alert('You must split the expense with at least one member.');
      return;
    }

    setExpenseLoading(true);
    setError('');

    try {
      // Calculate splits based on splitType
      const splitRows: { user_id: string; amount: number }[] = [];

      if (splitType === 'equal') {
        const N = checkedIds.length;
        // Integer-based division of cents to prevent float rounding differences
        const totalCents = Math.round(amountNum * 100);
        const baseCents = Math.floor(totalCents / N);
        let remainderCents = totalCents % N;

        checkedIds.forEach((id) => {
          // Distribute remainder cents to first few members
          const userCents = baseCents + (remainderCents > 0 ? 1 : 0);
          remainderCents--;
          splitRows.push({
            user_id: id,
            amount: userCents / 100,
          });
        });
      } else if (splitType === 'exact') {
        let sum = 0;
        checkedIds.forEach((id) => {
          const val = parseFloat(exactAmounts[id] || '0');
          sum += val;
          splitRows.push({
            user_id: id,
            amount: val,
          });
        });

        // Sum verification
        if (Math.abs(sum - amountNum) > 0.02) {
          throw new Error(`The sum of exact split amounts ($${sum.toFixed(2)}) must equal the total expense amount ($${amountNum.toFixed(2)}).`);
        }
      } else if (splitType === 'percentage') {
        let percentSum = 0;
        checkedIds.forEach((id) => {
          const pct = parseFloat(percentages[id] || '0');
          percentSum += pct;
        });

        if (Math.abs(percentSum - 100) > 0.1) {
          throw new Error(`The sum of split percentages (${percentSum.toFixed(1)}%) must equal exactly 100%.`);
        }

        const totalCents = Math.round(amountNum * 100);
        let allocatedCents = 0;

        checkedIds.forEach((id, index) => {
          const pct = parseFloat(percentages[id] || '0');
          // For the last user, assign the remaining cents to avoid rounding loss
          let userCents = 0;
          if (index === checkedIds.length - 1) {
            userCents = totalCents - allocatedCents;
          } else {
            userCents = Math.round((totalCents * pct) / 100);
            allocatedCents += userCents;
          }

          splitRows.push({
            user_id: id,
            amount: userCents / 100,
          });
        });
      }

      // 1. Create Expense
      const { data: newExpense, error: expErr } = await supabase
        .from('expenses')
        .insert({
          group_id: groupId,
          description: expenseTitle.trim(),
          amount: amountNum,
          paid_by: expensePayer,
          created_by: userId,
          date: new Date(expenseDate).toISOString(),
        })
        .select()
        .single();

      if (expErr) throw expErr;

      // 2. Create Splits
      const splitsPayload = splitRows.map((r) => ({
        expense_id: newExpense.id,
        user_id: r.user_id,
        amount: r.amount,
      }));

      const { error: splitErr } = await supabase
        .from('expense_splits')
        .insert(splitsPayload);

      if (splitErr) throw splitErr;

      // Reset & close
      setExpenseTitle('');
      setExpenseAmount('');
      setExactAmounts({});
      setPercentages({});
      setExpensePayer(userId);
      setSplitType('equal');
      setShowExpenseModal(false);
      fetchGroupData();
    } catch (err: any) {
      alert(err.message || 'Failed to add expense.');
    } finally {
      setExpenseLoading(false);
    }
  };

  // Handle Settle Up
  const handleSettleUp = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = parseFloat(settleAmount);
    if (isNaN(amountNum) || amountNum <= 0 || !settlePayee) return;

    if (settlePayer === settlePayee) {
      alert('The payer and payee cannot be the same person.');
      return;
    }

    setSettleLoading(true);

    try {
      const { error: settleErr } = await supabase
        .from('settlements')
        .insert({
          group_id: groupId,
          payer_id: settlePayer,
          payee_id: settlePayee,
          amount: amountNum,
          created_by: userId,
          date: new Date().toISOString(),
        });

      if (settleErr) throw settleErr;

      setSettleAmount('');
      setShowSettleModal(false);
      fetchGroupData();
    } catch (err: any) {
      alert(err.message || 'Failed to register settlement.');
    } finally {
      setSettleLoading(false);
    }
  };

  const myBalance = memberBalances[userId]?.netBalance || 0;

  return (
    <div className="group-details-container">
      {/* Back link */}
      <button onClick={onBack} className="back-btn">
        <ArrowLeft size={16} /> Back to Dashboard
      </button>

      {/* Group Header Card */}
      <div className="group-header-card">
        <div>
          <h1 style={{ fontSize: '28px', margin: 0, fontWeight: 800 }}>{groupName || 'Loading group...'}</h1>
          <div style={{ color: 'var(--text-secondary)', fontSize: '14px', marginTop: '4px' }}>
            {members.length} {members.length === 1 ? 'member' : 'members'}
          </div>
        </div>
        <div className="group-actions">
          <button 
            onClick={() => setShowSettleModal(true)} 
            className="btn btn-secondary flex-row gap-sm btn-sm"
            disabled={loading}
          >
            <DollarSign size={16} /> Settle Up
          </button>
          <button 
            onClick={() => setShowExpenseModal(true)} 
            className="btn btn-primary flex-row gap-sm btn-sm"
            disabled={loading}
          >
            <Plus size={16} /> Add Expense
          </button>
        </div>
      </div>

      {/* Balance message */}
      {!loading && (
        <div 
          className={`alert ${
            myBalance > 0.01 
              ? 'alert-success' 
              : myBalance < -0.01 
                ? 'alert-danger' 
                : 'btn-secondary'
          }`}
          style={{ 
            display: 'flex', 
            alignItems: 'center', 
            gap: '12px',
            backgroundColor: myBalance > 0.01 ? 'var(--owed-bg)' : myBalance < -0.01 ? 'var(--owe-bg)' : 'var(--bg-secondary)',
            border: `1px solid ${myBalance > 0.01 ? 'rgba(40,199,111,0.2)' : myBalance < -0.01 ? 'rgba(255,101,101,0.2)' : 'var(--border-color)'}`
          }}
        >
          {myBalance > 0.01 ? (
            <>
              <Check size={20} className="text-success" />
              <span>In this group, you are owed <strong>${myBalance.toFixed(2)}</strong></span>
            </>
          ) : myBalance < -0.01 ? (
            <>
              <AlertCircle size={20} style={{ color: 'var(--owe-color)' }} />
              <span>In this group, you owe <strong>${Math.abs(myBalance).toFixed(2)}</strong></span>
            </>
          ) : (
            <>
              <HelpCircle size={20} style={{ color: 'var(--text-secondary)' }} />
              <span>You are fully settled up in this group!</span>
            </>
          )}
        </div>
      )}

      {/* Main content grid */}
      <div className="grid-2-col">
        {/* Left Side: Expenses Feed */}
        <div>
          <div className="panel" style={{ minHeight: '400px' }}>
            <div className="panel-header">
              <h3 className="panel-title">Expenses</h3>
            </div>

            {loading ? (
              <div className="list-container">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="list-item shimmer" style={{ height: '70px', borderRadius: '12px' }}></div>
                ))}
              </div>
            ) : expenses.length === 0 && settlements.length === 0 ? (
              <div className="empty-state">
                <DollarSign size={40} className="empty-state-icon" />
                <p>No expenses added yet. Split your first bill!</p>
                <button onClick={() => setShowExpenseModal(true)} className="btn btn-secondary btn-sm">
                  Add Expense
                </button>
              </div>
            ) : (
              <div className="expense-feed">
                {/* Interleave expenses and settlements chronologically */}
                {[
                  ...expenses.map((e) => ({ ...e, type: 'expense' as const })),
                  ...settlements.map((s) => ({ ...s, type: 'settlement' as const }))
                ]
                  .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                  .map((item) => {
                    const dateObj = new Date(item.date);
                    const day = dateObj.getDate();
                    const month = dateObj.toLocaleDateString('en-US', { month: 'short' });

                    if (item.type === 'expense') {
                      const exp = item as Expense & { type: 'expense' };
                      const payer = members.find((m) => m.id === exp.paid_by);
                      const payerName = exp.paid_by === userId ? 'You' : (payer?.display_name || 'Someone');
                      
                      // Calculate my split
                      const mySplit = exp.expense_splits?.find((s) => s.user_id === userId);
                      const mySplitAmt = mySplit ? Number(mySplit.amount) : 0;
                      const didPay = exp.paid_by === userId;

                      return (
                        <div key={exp.id} className="expense-item">
                          <div className="flex-row">
                            <div className="expense-date-block">
                              <span>{month}</span>
                              <span className="expense-date-day">{day}</span>
                            </div>
                            <div className="expense-details">
                              <div className="expense-title">{exp.description}</div>
                              <div className="expense-payer-info">
                                {payerName} paid <strong>${Number(exp.amount).toFixed(2)}</strong>
                              </div>
                            </div>
                          </div>
                          
                          <div className="expense-pricing">
                            {didPay ? (
                              <div className="price-column">
                                <span className="price-label">you lent</span>
                                <span className="price-amt owed">
                                  ${(Number(exp.amount) - mySplitAmt).toFixed(2)}
                                </span>
                              </div>
                            ) : mySplitAmt > 0 ? (
                              <div className="price-column">
                                <span className="price-label">you borrowed</span>
                                <span className="price-amt owe">${mySplitAmt.toFixed(2)}</span>
                              </div>
                            ) : (
                              <div className="price-column">
                                <span className="price-label">not involved</span>
                                <span className="price-amt" style={{ color: 'var(--text-secondary)' }}>$0.00</span>
                              </div>
                            )}

                            {(exp.created_by === userId || exp.paid_by === userId) && (
                              <button 
                                onClick={() => handleDeleteExpense(exp.id)} 
                                style={{ color: 'var(--text-muted)', marginLeft: '12px' }}
                                title="Delete expense"
                              >
                                <Trash2 size={16} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    } else {
                      // Settlement
                      const set = item as Settlement & { type: 'settlement' };
                      const payer = members.find((m) => m.id === set.payer_id);
                      const payee = members.find((m) => m.id === set.payee_id);
                      
                      const payerName = set.payer_id === userId ? 'You' : (payer?.display_name || 'Someone');
                      const payeeName = set.payee_id === userId ? 'You' : (payee?.display_name || 'Someone');

                      return (
                        <div 
                          key={set.id} 
                          className="expense-item" 
                          style={{ 
                            borderLeft: '4px solid var(--primary)', 
                            backgroundColor: 'rgba(28, 194, 159, 0.05)'
                          }}
                        >
                          <div className="flex-row">
                            <div className="expense-date-block" style={{ backgroundColor: 'rgba(28, 194, 159, 0.1)' }}>
                              <span>{month}</span>
                              <span className="expense-date-day" style={{ color: 'var(--primary)' }}>{day}</span>
                            </div>
                            <div className="expense-details">
                              <div className="expense-title" style={{ fontSize: '14px', color: 'var(--primary)', fontWeight: '600' }}>
                                Payment
                              </div>
                              <div className="expense-payer-info">
                                <strong>{payerName}</strong> paid <strong>{payeeName}</strong> <strong>${Number(set.amount).toFixed(2)}</strong>
                              </div>
                            </div>
                          </div>
                          
                          <div className="expense-pricing" style={{ alignItems: 'center' }}>
                            <span style={{ fontSize: '13px', color: 'var(--primary)', fontWeight: '500' }}>
                              settled
                            </span>
                            
                            {(set.created_by === userId || set.payer_id === userId || set.payee_id === userId) && (
                              <button 
                                onClick={() => handleDeleteSettlement(set.id)} 
                                style={{ color: 'var(--text-muted)', marginLeft: '12px' }}
                                title="Delete settlement record"
                              >
                                <Trash2 size={16} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    }
                  })}
              </div>
            )}
          </div>
        </div>

        {/* Right Side: Members list and Simplified Debts */}
        <div>
          {/* Members Panel */}
          <div className="panel" style={{ marginBottom: '24px' }}>
            <div className="panel-header">
              <h3 className="panel-title">Members</h3>
              <button 
                onClick={() => setShowMemberModal(true)} 
                className="btn btn-secondary btn-sm flex-row gap-sm"
                style={{ padding: '6px 10px', fontSize: '12px' }}
              >
                <UserPlus size={14} /> Add
              </button>
            </div>

            {loading ? (
              <div className="list-container">
                {[1, 2].map((n) => (
                  <div key={n} className="list-item shimmer" style={{ height: '45px', borderRadius: '10px' }}></div>
                ))}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {members.map((member) => {
                  const mBal = memberBalances[member.id]?.netBalance || 0;
                  return (
                    <div 
                      key={member.id} 
                      className="flex-between"
                      style={{ 
                        padding: '10px 14px', 
                        backgroundColor: 'var(--bg-tertiary)', 
                        borderRadius: '10px'
                      }}
                    >
                      <div className="flex-row gap-sm" style={{ minWidth: 0 }}>
                        <img 
                          src={member.avatar_url} 
                          alt={member.display_name} 
                          className="avatar" 
                          style={{ width: '32px', height: '32px' }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div 
                            style={{ 
                              fontSize: '13px', 
                              fontWeight: '600',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis'
                            }}
                          >
                            {member.display_name || member.email.split('@')[0]} {member.id === userId && '(You)'}
                          </div>
                        </div>
                      </div>
                      <div style={{ fontSize: '12px', fontWeight: '600' }}>
                        {mBal > 0.01 ? (
                          <span className="text-success" style={{ color: 'var(--owed-color)' }}>
                            +${mBal.toFixed(2)}
                          </span>
                        ) : mBal < -0.01 ? (
                          <span style={{ color: 'var(--owe-color)' }}>
                            -${Math.abs(mBal).toFixed(2)}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-secondary)' }}>$0.00</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Simplified Debts Panel */}
          <div className="panel">
            <div className="panel-header">
              <h3 className="panel-title flex-row gap-sm">
                Simplified Debts
              </h3>
            </div>

            {loading ? (
              <div className="list-container">
                <div className="list-item shimmer" style={{ height: '40px' }}></div>
              </div>
            ) : simplifiedDebts.length === 0 ? (
              <div className="empty-state" style={{ padding: '16px' }}>
                <Check size={28} style={{ color: 'var(--owed-color)' }} />
                <p style={{ fontSize: '13px' }}>Everyone is fully settled!</p>
              </div>
            ) : (
              <div className="debts-list">
                {simplifiedDebts.map((debt, index) => (
                  <div 
                    key={index} 
                    className="flex-between"
                    style={{ 
                      padding: '10px 14px', 
                      backgroundColor: 'var(--bg-tertiary)', 
                      borderRadius: '10px',
                      fontSize: '13px'
                    }}
                  >
                    <div>
                      <strong>{debt.fromId === userId ? 'You' : debt.fromName}</strong> owes <strong>{debt.toId === userId ? 'You' : debt.toName}</strong>
                    </div>
                    <div style={{ fontWeight: '700', color: debt.fromId === userId ? 'var(--owe-color)' : 'var(--owed-color)' }}>
                      ${debt.amount.toFixed(2)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Add Member Modal */}
      {showMemberModal && (
        <div className="modal-overlay" onClick={() => setShowMemberModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title flex-row gap-sm">
                <UserPlus size={18} /> Add Group Member
              </h3>
              <button onClick={() => setShowMemberModal(false)} style={{ fontSize: '20px', color: 'var(--text-secondary)' }}>×</button>
            </div>
            <form onSubmit={handleAddMember}>
              <div className="modal-body">
                {error && <div className="alert alert-danger" style={{ fontSize: '13px' }}>{error}</div>}
                <div className="form-group">
                  <label className="form-label">User Email Address</label>
                  <input
                    type="email"
                    className="form-control"
                    placeholder="user@example.com"
                    value={newMemberEmail}
                    onChange={(e) => setNewMemberEmail(e.target.value)}
                    required
                    autoFocus
                  />
                  <p style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                    The user must have registered an account on this portal first to sync their profile.
                  </p>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" onClick={() => setShowMemberModal(false)} className="btn btn-secondary btn-sm">
                  Cancel
                </button>
                <button type="submit" disabled={memberLoading} className="btn btn-primary btn-sm">
                  {memberLoading ? 'Adding...' : 'Add to Group'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Expense Modal */}
      {showExpenseModal && (
        <div className="modal-overlay" onClick={() => setShowExpenseModal(false)}>
          <div className="modal-content" style={{ maxWidth: '540px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">Add an Expense</h3>
              <button onClick={() => setShowExpenseModal(false)} style={{ fontSize: '20px', color: 'var(--text-secondary)' }}>×</button>
            </div>
            <form onSubmit={handleAddExpense}>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">Description</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. Dinner, Groceries, Flight tickets"
                    value={expenseTitle}
                    onChange={(e) => setExpenseTitle(e.target.value)}
                    required
                    autoFocus
                  />
                </div>

                <div className="grid-2-col-equal">
                  <div className="form-group">
                    <label className="form-label flex-row gap-sm">
                      <DollarSign size={14} /> Total Amount ($)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      className="form-control"
                      placeholder="0.00"
                      value={expenseAmount}
                      onChange={(e) => setExpenseAmount(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label flex-row gap-sm">
                      <Calendar size={14} /> Date
                    </label>
                    <input
                      type="date"
                      className="form-control"
                      value={expenseDate}
                      onChange={(e) => setExpenseDate(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label flex-row gap-sm">
                    <User size={14} /> Paid By
                  </label>
                  <select
                    className="form-control"
                    value={expensePayer}
                    onChange={(e) => setExpensePayer(e.target.value)}
                    required
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id === userId ? 'You' : m.display_name || m.email}
                      </option>
                    ))}
                  </select>
                </div>

                {/* SPLIT CALCULATOR SECTION */}
                <div className="split-selector">
                  <label className="form-label" style={{ fontWeight: '600' }}>Split Options</label>
                  <div className="split-type-tabs">
                    <button
                      type="button"
                      className={`split-tab ${splitType === 'equal' ? 'active' : ''}`}
                      onClick={() => setSplitType('equal')}
                    >
                      Equally
                    </button>
                    <button
                      type="button"
                      className={`split-tab ${splitType === 'exact' ? 'active' : ''}`}
                      onClick={() => setSplitType('exact')}
                    >
                      Exact Amounts
                    </button>
                    <button
                      type="button"
                      className={`split-tab ${splitType === 'percentage' ? 'active' : ''}`}
                      onClick={() => setSplitType('percentage')}
                    >
                      Percentages
                    </button>
                  </div>

                  <div className="split-list">
                    {members.map((m) => (
                      <div key={m.id} className="split-list-item">
                        <label className="flex-row gap-sm" style={{ fontSize: '13px' }}>
                          <input
                            type="checkbox"
                            checked={splitChecked[m.id] || false}
                            onChange={(e) => {
                              setSplitChecked({
                                ...splitChecked,
                                [m.id]: e.target.checked
                              });
                            }}
                          />
                          {m.id === userId ? 'You' : m.display_name || m.email}
                        </label>

                        {splitChecked[m.id] && (
                          <div className="split-input-wrapper">
                            {splitType === 'equal' && (
                              <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                                {(() => {
                                  const amt = parseFloat(expenseAmount || '0');
                                  const count = Object.values(splitChecked).filter(Boolean).length;
                                  return count > 0 ? `$${(amt / count).toFixed(2)}` : '$0.00';
                                })()}
                              </span>
                            )}

                            {splitType === 'exact' && (
                              <>
                                <span style={{ fontSize: '13px' }}>$</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  className="form-control split-input"
                                  placeholder="0.00"
                                  value={exactAmounts[m.id] || ''}
                                  onChange={(e) => {
                                    setExactAmounts({
                                      ...exactAmounts,
                                      [m.id]: e.target.value
                                    });
                                  }}
                                />
                              </>
                            )}

                            {splitType === 'percentage' && (
                              <>
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  className="form-control split-input"
                                  placeholder="0"
                                  value={percentages[m.id] || ''}
                                  onChange={(e) => {
                                    setPercentages({
                                      ...percentages,
                                      [m.id]: e.target.value
                                    });
                                  }}
                                />
                                <span style={{ fontSize: '13px' }}>%</span>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" onClick={() => setShowExpenseModal(false)} className="btn btn-secondary btn-sm">
                  Cancel
                </button>
                <button type="submit" disabled={expenseLoading} className="btn btn-primary btn-sm">
                  {expenseLoading ? 'Adding...' : 'Add Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Settle Up Modal */}
      {showSettleModal && (
        <div className="modal-overlay" onClick={() => setShowSettleModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">Record a Payment</h3>
              <button onClick={() => setShowSettleModal(false)} style={{ fontSize: '20px', color: 'var(--text-secondary)' }}>×</button>
            </div>
            <form onSubmit={handleSettleUp}>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">Who Paid?</label>
                  <select
                    className="form-control"
                    value={settlePayer}
                    onChange={(e) => setSettlePayer(e.target.value)}
                    required
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id === userId ? 'You' : m.display_name || m.email}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Who Received?</label>
                  <select
                    className="form-control"
                    value={settlePayee}
                    onChange={(e) => setSettlePayee(e.target.value)}
                    required
                  >
                    <option value="" disabled>Select member...</option>
                    {members
                      .filter((m) => m.id !== settlePayer)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id === userId ? 'You' : m.display_name || m.email}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label flex-row gap-sm">
                    <DollarSign size={14} /> Settlement Amount ($)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    className="form-control"
                    placeholder="0.00"
                    value={settleAmount}
                    onChange={(e) => setSettleAmount(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" onClick={() => setShowSettleModal(false)} className="btn btn-secondary btn-sm">
                  Cancel
                </button>
                <button type="submit" disabled={settleLoading} className="btn btn-primary btn-sm">
                  {settleLoading ? 'Recording...' : 'Record Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
