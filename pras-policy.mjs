// Institution-level rules. This installation keeps document submission + manual approval.
// Other award strategies can be added here after their thresholds and exceptions are defined.
export const defaultPrasPolicy={mode:'submission',instructions:'Entrega tu documento o nota del mes. El jefe lo revisará y aprobará el Pras antes de incluir el adicional en el pago.'};
export async function prasPolicy(e){const row=await e.DB.prepare('SELECT value FROM settings WHERE key=?').bind('pras-policy').first();if(!row)return {...defaultPrasPolicy};const stored=JSON.parse(row.value);return {...defaultPrasPolicy,instructions:typeof stored.instructions==='string'?stored.instructions:defaultPrasPolicy.instructions}}
