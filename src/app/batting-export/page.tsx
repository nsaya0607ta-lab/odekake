"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { saveKey, oldSaveKey } from "@/lib/games/batting/progress";

export default function BattingExport() {
  const [status, setStatus] = useState("");
  async function download() {
    setStatus("記録を確認しています…");
    try {
      const {data,error}=await createClient().auth.getUser();
      if (error || !data.user) return setStatus("もう一度ログインしてください。");
      const uid=data.user.id;
      const save=localStorage.getItem(saveKey(uid))??localStorage.getItem(oldSaveKey(uid));
      const log=localStorage.getItem("odekake_batting_game:"+uid);
      if(!save&&!log) return setStatus("記録が見つかりません。遊んだときと同じ端末・ブラウザ・アカウントで開いてください。");
      const link=document.createElement("a");
      link.href=URL.createObjectURL(new Blob([JSON.stringify({format:"wanko-1",uid,save,log})],{type:"application/json"}));
      link.download="wanko-batting.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      setStatus("独立版の左上の矢印から「端末の記録を引き継ぐ」を開き、保存したファイルを選んでください。");
    } catch {
      setStatus("記録を書き出せませんでした。ブラウザの保存設定をご確認ください。");
    }
  }
  return <main style={{maxWidth:420,margin:"auto",padding:"15vh 24px",lineHeight:1.9}}>
    <h1 style={{fontSize:23}}>バッティングの記録を引き継ぐ</h1>
    <p style={{margin:"16px 0"}}>バットやスタンプ、試合の続きをファイルに保存します。元の記録は残ります。フレンドとランキングの引き継ぎには、この操作は不要です。</p>
    <button type="button" style={{background:"#195641",color:"white",padding:"12px 24px",borderRadius:32}} onClick={download}>記録を書き出す</button>
    <p role="status" style={{margin:"16px 0"}}>{status}</p>
    <a href="/games/batting-center">打席にもどる</a>
  </main>;
}
