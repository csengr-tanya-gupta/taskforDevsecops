import React, { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { calculateBalances, simplifyDebts } from '../utils/debtSimplifier';
import type { Profile, Expense, Settlement, Debt } from '../utils/debtSimplifier';
import { Users, Plus, ArrowUpRight, ArrowDownLeft, DollarSign, Wallet, HelpCircle, LogOut } from 'lucide-react';

interface DashboardProps {
  userId: string;
  onSelectGroup: (groupId: string) => void;
  onLogout: () => void;
}

interface GroupInfo {
  id: string;
  name: string;
  created_at: string;
  userBalance: number;
}

export default function Dashboard({ userId, onSelectGroup, onLogout }: DashboardProps) {
  const [groups, setGroups] = useState<GroupInfo[]>([]);
  const [overallOwed, setOverallOwed] = useState(0);
  const [overallOwe, setOverallOwe] = useState(0);
  const [overallNet, setOverallNet] = useState(0);
  const [allDebts, setAllDebts] = useState<Debt[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [createLoading, setCreateLoading] = useState(false);
  const [error, setError] = useState('');

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      setError('');

      // 1. Fetch group memberships
      const { data: memberRows, error: memberErr } = await supabase
        .from('group_members')
        .select('group_id, groups(id, name, created_at)')
        .eq('user_id', userId);

      if (memberErr) throw memberErr;

      const groupRows = (memberRows || [])
        .map((r: any) => r.groups)
        .filter((g: any) => g !== null);

      if (groupRows.length === 0) {
        setGroups([]);
        setOverallOwe(0);
        setOverallOwed(0);
        setOverallNet(0);
        setAllDebts([]);
        return;
      }

      const groupIds = groupRows.map((g) => g.id);

      // 2. Fetch all group members, expenses, and settlements for these groups
      const [membersRes, expensesRes, settlementsRes] = await Promise.all([
        supabase
          .from('group_members')
          .select('group_id, user_id, profiles(id, email, display_name, avatar_url)')
          .in('group_id', groupIds),
        supabase
          .from('expenses')
          .select('*, expense_splits(*)')
          .in('group_id', groupIds),
        supabase
          .from('settlements')
          .select('*')
          .in('group_id', groupIds),
      ]);

      if (membersRes.error) throw membersRes.error;
      if (expensesRes.error) throw expensesRes.error;
      if (settlementsRes.error) throw settlementsRes.error;

      const allMembers = membersRes.data || [];
      const allExpenses = expensesRes.data || [];
      const allSettlements = settlementsRes.data || [];

      // Calculate balances for each group
      let totalOwed = 0;
      let totalOwe = 0;
      const groupsWithBalances: GroupInfo[] = [];
      const aggregatedDebts: Debt[] = [];

      groupRows.forEach((group) => {
        // Find members of this group
        const groupMembers = allMembers
          .filter((m: any) => m.group_id === group.id)
          .map((m: any) => m.profiles as Profile)
          .filter((p): p is Profile => p !== null);

        // Find expenses in this group
        const groupExpenses = allExpenses.filter((e) => e.group_id === group.id) as Expense[];

        // Find settlements in this group
        const groupSettlements = allSettlements.filter((s) => s.group_id === group.id) as Settlement[];

        // Calculate balances
        const balances = calculateBalances(groupMembers, groupExpenses, groupSettlements);
        const myBalanceObj = balances[userId];
        const userBal = myBalanceObj ? myBalanceObj.netBalance : 0;

        groupsWithBalances.push({
          id: group.id,
          name: group.name,
          created_at: group.created_at,
          userBalance: userBal,
        });

        if (userBal > 0) {
          totalOwed += userBal;
        } else if (userBal < 0) {
          totalOwe += Math.abs(userBal);
        }

        // Simplify debts for this group and collect them
        const groupDebts = simplifyDebts(balances);
        // Filter debts involving this user
        groupDebts.forEach((debt) => {
          if (debt.fromId === userId || debt.toId === userId) {
            aggregatedDebts.push(debt);
          }
        });
      });

      // Group aggregated debts by friend to combine them if they appear in multiple groups
      // For simplicity, we can just show them directly with the group name, or group by user:
      // Let's group by user to give a clean "who owes whom overall" dashboard
      const combinedDebtsMap: Record<string, { name: string; amount: number; isOwed: boolean }> = {};
      aggregatedDebts.forEach((d) => {
        if (d.fromId === userId) {
          // I owe someone
          const key = d.toId;
          if (!combinedDebtsMap[key]) {
            combinedDebtsMap[key] = { name: d.toName, amount: 0, isOwed: false };
          }
          combinedDebtsMap[key].amount += d.amount;
        } else {
          // Someone owes me
          const key = d.fromId;
          if (!combinedDebtsMap[key]) {
            combinedDebtsMap[key] = { name: d.fromName, amount: 0, isOwed: true };
          }
          combinedDebtsMap[key].amount += d.amount;
        }
      });

      // Convert combined map back to Debt structure
      const simplifiedAggDebts: Debt[] = Object.entries(combinedDebtsMap).map(([friendId, data]) => {
        return {
          fromId: data.isOwed ? friendId : userId,
          fromName: data.isOwed ? data.name : 'You',
          toId: data.isOwed ? userId : friendId,
          toName: data.isOwed ? 'You' : data.name,
          amount: Math.round(data.amount * 100) / 100,
        };
      });

      setGroups(groupsWithBalances);
      setOverallOwed(totalOwed);
      setOverallOwe(totalOwe);
      setOverallNet(totalOwed - totalOwe);
      setAllDebts(simplifiedAggDebts);
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Failed to load dashboard data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [userId]);

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;

    setCreateLoading(true);
    setError('');

    try {
      // 1. Create group
      const { data: newGroup, error: groupErr } = await supabase
        .from('groups')
        .insert({
          name: newGroupName.trim(),
          created_by: userId,
        })
        .select()
        .single();

      if (groupErr) throw groupErr;

      // 2. Add current user as member
      const { error: memberErr } = await supabase
        .from('group_members')
        .insert({
          group_id: newGroup.id,
          user_id: userId,
        });

      if (memberErr) throw memberErr;

      // Reset form and close
      setNewGroupName('');
      setShowCreateModal(false);
      fetchDashboardData();
    } catch (err: any) {
      setError(err.message || 'Failed to create group.');
    } finally {
      setCreateLoading(false);
    }
  };

  return (
    <div>
      {/* Top dashboard header */}
      <div className="panel-header" style={{ marginBottom: '24px' }}>
        <div>
          <h1 style={{ fontSize: '28px', margin: 0, fontWeight: 800 }}>Dashboard</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '14px' }}>Keep track of your shared expenses</p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button onClick={() => setShowCreateModal(true)} className="btn btn-primary flex-row gap-sm btn-sm">
            <Plus size={16} /> New Group
          </button>
          <button onClick={onLogout} className="btn btn-secondary flex-row gap-sm btn-sm" title="Log Out">
            <LogOut size={16} /> Log Out
          </button>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      {/* Balances summary cards */}
      <div className="balances-summary">
        <div className="balance-card">
          <div className="balance-label flex-row gap-sm justify-center">
            <Wallet size={14} /> Total Balance
          </div>
          <div className={`balance-val ${overallNet > 0.01 ? 'positive' : overallNet < -0.01 ? 'negative' : 'neutral'}`}>
            {overallNet > 0.01 ? '+' : ''}${Math.abs(overallNet).toFixed(2)}
          </div>
        </div>
        <div className="balance-card">
          <div className="balance-label flex-row gap-sm justify-center">
            <ArrowDownLeft size={14} style={{ color: 'var(--owe-color)' }} /> You Owe
          </div>
          <div className="balance-val negative">${overallOwe.toFixed(2)}</div>
        </div>
        <div className="balance-card">
          <div className="balance-label flex-row gap-sm justify-center">
            <ArrowUpRight size={14} style={{ color: 'var(--owed-color)' }} /> You Are Owed
          </div>
          <div className="balance-val positive">${overallOwed.toFixed(2)}</div>
        </div>
      </div>

      <div className="grid-2-col">
        {/* Left Side: Groups List */}
        <div>
          <div className="panel" style={{ minHeight: '300px' }}>
            <div className="panel-header">
              <h3 className="panel-title flex-row gap-sm">
                <Users size={18} /> Groups
              </h3>
            </div>

            {loading ? (
              <div className="list-container">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="list-item shimmer" style={{ height: '70px', borderRadius: '12px' }}></div>
                ))}
              </div>
            ) : groups.length === 0 ? (
              <div className="empty-state">
                <Users size={40} className="empty-state-icon" />
                <p>You are not in any groups yet.</p>
                <button onClick={() => setShowCreateModal(true)} className="btn btn-secondary btn-sm">
                  Create a Group
                </button>
              </div>
            ) : (
              <div className="list-container">
                {groups.map((group) => (
                  <div key={group.id} className="list-item" onClick={() => onSelectGroup(group.id)}>
                    <div className="list-item-left">
                      <div className="list-item-avatar">
                        {group.name.substring(0, 2).toUpperCase()}
                      </div>
                      <div className="list-item-info">
                        <span className="list-item-title">{group.name}</span>
                        <span className="list-item-desc">
                          Created {new Date(group.created_at).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                    <div className="list-item-right">
                      {group.userBalance > 0.01 ? (
                        <div className="list-item-balance positive">
                          you are owed <span style={{ display: 'block', fontSize: '15px' }}>${group.userBalance.toFixed(2)}</span>
                        </div>
                      ) : group.userBalance < -0.01 ? (
                        <div className="list-item-balance negative">
                          you owe <span style={{ display: 'block', fontSize: '15px' }}>${Math.abs(group.userBalance).toFixed(2)}</span>
                        </div>
                      ) : (
                        <div className="list-item-balance neutral">settled up</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Side: Simplified overall debts */}
        <div>
          <div className="panel" style={{ minHeight: '300px' }}>
            <div className="panel-header">
              <h3 className="panel-title flex-row gap-sm">
                <DollarSign size={18} /> Settle Debts
              </h3>
            </div>

            {loading ? (
              <div className="list-container">
                {[1, 2].map((n) => (
                  <div key={n} className="list-item shimmer" style={{ height: '60px', borderRadius: '12px' }}></div>
                ))}
              </div>
            ) : allDebts.length === 0 ? (
              <div className="empty-state" style={{ padding: '24px' }}>
                <HelpCircle size={32} className="empty-state-icon" />
                <p style={{ fontSize: '14px' }}>All balances are completely settled!</p>
              </div>
            ) : (
              <div className="debts-list">
                {allDebts.map((debt, index) => {
                  const isOwed = debt.toId === userId;
                  const friendName = isOwed ? debt.fromName : debt.toName;
                  return (
                    <div 
                      key={index} 
                      className={`debt-item ${isOwed ? 'owed' : ''}`}
                    >
                      <div>
                        <div className="debt-direction">
                          {isOwed ? (
                            <>
                              <strong>{friendName}</strong> owes you
                            </>
                          ) : (
                            <>
                              You owe <strong>{friendName}</strong>
                            </>
                          )}
                        </div>
                        <div className={`debt-amount ${isOwed ? 'owed' : 'owe'}`}>
                          ${debt.amount.toFixed(2)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Create Group Modal */}
      {showCreateModal && (
        <div className="modal-overlay" onClick={() => setShowCreateModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">Create a New Group</h3>
              <button onClick={() => setShowCreateModal(false)} style={{ fontSize: '20px', color: 'var(--text-secondary)' }}>×</button>
            </div>
            <form onSubmit={handleCreateGroup}>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">Group Name</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. Apartment, Trip to Paris"
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    required
                    autoFocus
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" onClick={() => setShowCreateModal(false)} className="btn btn-secondary btn-sm">
                  Cancel
                </button>
                <button type="submit" disabled={createLoading} className="btn btn-primary btn-sm">
                  {createLoading ? 'Creating...' : 'Create Group'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
