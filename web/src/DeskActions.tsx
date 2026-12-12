import React, { createContext, useContext, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { t } from "./locale";

// Actions stay owned by the active form and are mounted once in the case bar.
// Forms outside the case desk retain their inline controls.
export const DeskSlot = createContext<HTMLDivElement | null>(null);
export function DeskActions({children}:{children:React.ReactNode}) {
  const slot = useContext(DeskSlot);
  return slot ? createPortal(children,slot) : <>{children}</>;
}

export function DeskDialog({title,close,children,busy=false,wide=false}:{
  title:string;close:()=>void;children:React.ReactNode;busy?:boolean;wide?:boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  return <dialog ref={ref} className={"desk-dialog"+(wide?" desk-wide":"")} aria-label={title}
    onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <div className="desk-subhead">
      <h2>{title}</h2>
      <button type="button" className="desk-link" disabled={busy} aria-label={t("Schließen","Close")} onClick={close}><X size={20}/></button>
    </div>
    {children}
  </dialog>;
}
