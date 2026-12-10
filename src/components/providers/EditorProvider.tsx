"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { Goal } from "@/lib/types";
import { ItemModal, type ItemEditorRequest } from "../ItemModal";
import { GoalModal } from "../GoalModal";

interface EditorCtx {
  openItem: (req?: ItemEditorRequest) => void;
  openGoal: (goal?: Goal) => void;
}

const EditorContext = createContext<EditorCtx>({ openItem: () => {}, openGoal: () => {} });

export function useEditor() {
  return useContext(EditorContext);
}

export function EditorProvider({ children }: { children: React.ReactNode }) {
  const [itemReq, setItemReq] = useState<(ItemEditorRequest & { key: number }) | null>(null);
  const [goalReq, setGoalReq] = useState<{ goal?: Goal; key: number } | null>(null);

  const openItem = useCallback(
    (req: ItemEditorRequest = {}) => setItemReq({ ...req, key: Date.now() }),
    [],
  );
  const openGoal = useCallback((goal?: Goal) => setGoalReq({ goal, key: Date.now() }), []);
  const closeItem = useCallback(() => setItemReq(null), []);
  const closeGoal = useCallback(() => setGoalReq(null), []);

  const value = useMemo(() => ({ openItem, openGoal }), [openItem, openGoal]);

  return (
    <EditorContext.Provider value={value}>
      {children}
      {itemReq && <ItemModal key={itemReq.key} request={itemReq} onClose={closeItem} />}
      {goalReq && <GoalModal key={goalReq.key} goal={goalReq.goal} onClose={closeGoal} />}
    </EditorContext.Provider>
  );
}
