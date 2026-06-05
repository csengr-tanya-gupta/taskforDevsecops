-- Create public profiles table
CREATE TABLE public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    display_name TEXT,
    avatar_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS for profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Create public groups table
CREATE TABLE public.groups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL
);

-- Enable RLS for groups
ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;

-- Create public group_members table (many-to-many relationship)
CREATE TABLE public.group_members (
    group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (group_id, user_id)
);

-- Enable RLS for group_members
ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;

-- Create public expenses table
CREATE TABLE public.expenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE, -- nullable for individual expenses
    description TEXT NOT NULL,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    paid_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    date TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS for expenses
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

-- Create public expense_splits table
CREATE TABLE public.expense_splits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    expense_id UUID NOT NULL REFERENCES public.expenses(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
    UNIQUE (expense_id, user_id)
);

-- Enable RLS for expense_splits
ALTER TABLE public.expense_splits ENABLE ROW LEVEL SECURITY;

-- Create public settlements table
CREATE TABLE public.settlements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE, -- nullable for individual settlements
    payer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    payee_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    date TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS for settlements
ALTER TABLE public.settlements ENABLE ROW LEVEL SECURITY;


--------------------------------------------------------------------------------
-- TRIGGER TO SYNC AUTH.USERS TO PUBLIC.PROFILES
--------------------------------------------------------------------------------

-- Create trigger function
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
DECLARE
    fallback_name TEXT;
    avatar TEXT;
BEGIN
    fallback_name := split_part(new.email, '@', 1);
    avatar := 'https://api.dicebear.com/7.x/initials/svg?seed=' || fallback_name;

    INSERT INTO public.profiles (id, email, display_name, avatar_url)
    VALUES (
        new.id,
        new.email,
        COALESCE(new.raw_user_meta_data->>'display_name', fallback_name),
        COALESCE(new.raw_user_meta_data->>'avatar_url', avatar)
    );
    RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Bind the trigger
CREATE OR REPLACE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();


--------------------------------------------------------------------------------
-- ROW LEVEL SECURITY POLICIES
--------------------------------------------------------------------------------

-- Profiles Policies
CREATE POLICY "Allow public read access to profiles"
    ON public.profiles FOR SELECT
    TO authenticated
    USING (true);

CREATE POLICY "Allow users to update their own profile"
    ON public.profiles FOR UPDATE
    TO authenticated
    USING (auth.uid() = id);

-- Groups Policies
CREATE POLICY "Allow users to read groups they are members of"
    ON public.groups FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.group_members
            WHERE group_members.group_id = groups.id
            AND group_members.user_id = auth.uid()
        )
    );

CREATE POLICY "Allow authenticated users to create groups"
    ON public.groups FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = created_by);

CREATE POLICY "Allow members to update their groups"
    ON public.groups FOR UPDATE
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.group_members
            WHERE group_members.group_id = groups.id
            AND group_members.user_id = auth.uid()
        )
    );

-- Group Members Policies
CREATE POLICY "Allow members to view group memberships"
    ON public.group_members FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.group_members as gm
            WHERE gm.group_id = group_members.group_id
            AND gm.user_id = auth.uid()
        ) OR auth.uid() = user_id
    );

CREATE POLICY "Allow members to add other members to a group"
    ON public.group_members FOR INSERT
    TO authenticated
    WITH CHECK (
        auth.uid() = user_id
        OR
        EXISTS (
            SELECT 1 FROM public.group_members as gm
            WHERE gm.group_id = group_members.group_id
            AND gm.user_id = auth.uid()
        )
        OR
        EXISTS (
            SELECT 1 FROM public.groups
            WHERE groups.id = group_members.group_id
            AND groups.created_by = auth.uid()
        )
    );

CREATE POLICY "Allow members to remove members from group"
    ON public.group_members FOR DELETE
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.group_members as gm
            WHERE gm.group_id = group_members.group_id
            AND gm.user_id = auth.uid()
        )
    );

-- Expenses Policies
CREATE POLICY "Allow users to view expenses in their groups"
    ON public.expenses FOR SELECT
    TO authenticated
    USING (
        (group_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.group_members
            WHERE group_members.group_id = expenses.group_id
            AND group_members.user_id = auth.uid()
        ))
        OR
        (group_id IS NULL AND (paid_by = auth.uid() OR created_by = auth.uid() OR EXISTS (
            SELECT 1 FROM public.expense_splits
            WHERE expense_splits.expense_id = expenses.id
            AND expense_splits.user_id = auth.uid()
        )))
    );

CREATE POLICY "Allow users to insert expenses they paid or created"
    ON public.expenses FOR INSERT
    TO authenticated
    WITH CHECK (
        auth.uid() = created_by AND (
            group_id IS NULL OR EXISTS (
                SELECT 1 FROM public.group_members
                WHERE group_members.group_id = expenses.group_id
                AND group_members.user_id = auth.uid()
            )
        )
    );

CREATE POLICY "Allow creators or payers to update expenses"
    ON public.expenses FOR UPDATE
    TO authenticated
    USING (
        auth.uid() = created_by OR auth.uid() = paid_by
    );

CREATE POLICY "Allow creators or payers to delete expenses"
    ON public.expenses FOR DELETE
    TO authenticated
    USING (
        auth.uid() = created_by OR auth.uid() = paid_by
    );

-- Expense Splits Policies
CREATE POLICY "Allow users to view splits they are involved in or in their groups"
    ON public.expense_splits FOR SELECT
    TO authenticated
    USING (
        user_id = auth.uid() OR EXISTS (
            SELECT 1 FROM public.expenses
            WHERE expenses.id = expense_splits.expense_id
            AND (
                expenses.paid_by = auth.uid() OR
                expenses.created_by = auth.uid() OR
                (expenses.group_id IS NOT NULL AND EXISTS (
                    SELECT 1 FROM public.group_members
                    WHERE group_members.group_id = expenses.group_id
                    AND group_members.user_id = auth.uid()
                ))
            )
        )
    );

CREATE POLICY "Allow users to insert splits for expenses they created"
    ON public.expense_splits FOR INSERT
    TO authenticated
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.expenses
            WHERE expenses.id = expense_splits.expense_id
            AND expenses.created_by = auth.uid()
        )
    );

CREATE POLICY "Allow users to update splits for expenses they created"
    ON public.expense_splits FOR UPDATE
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.expenses
            WHERE expenses.id = expense_splits.expense_id
            AND expenses.created_by = auth.uid()
        )
    );

CREATE POLICY "Allow users to delete splits for expenses they created"
    ON public.expense_splits FOR DELETE
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.expenses
            WHERE expenses.id = expense_splits.expense_id
            AND expenses.created_by = auth.uid()
        )
    );

-- Settlements Policies
CREATE POLICY "Allow users to view settlements in their groups"
    ON public.settlements FOR SELECT
    TO authenticated
    USING (
        (group_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.group_members
            WHERE group_members.group_id = settlements.group_id
            AND group_members.user_id = auth.uid()
        ))
        OR
        (group_id IS NULL AND (payer_id = auth.uid() OR payee_id = auth.uid() OR created_by = auth.uid()))
    );

CREATE POLICY "Allow users to create settlements"
    ON public.settlements FOR INSERT
    TO authenticated
    WITH CHECK (
        auth.uid() = created_by AND (
            group_id IS NULL OR EXISTS (
                SELECT 1 FROM public.group_members
                WHERE group_members.group_id = settlements.group_id
                AND group_members.user_id = auth.uid()
            )
        )
    );

CREATE POLICY "Allow creators to delete settlements"
    ON public.settlements FOR DELETE
    TO authenticated
    USING (
        auth.uid() = created_by OR auth.uid() = payer_id OR auth.uid() = payee_id
    );
