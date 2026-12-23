import {useState} from 'react';

const size = 25;
export function useDirectoryPage<T>(rows:T[], label:string, scopeKey='') {
  const [position,setPosition] = useState({key:scopeKey,index:0});
  const index = position.key === scopeKey ? position.index : 0;
  const pages = Math.ceil(rows.length / size);
  const page = Math.max(0, Math.min(index,pages-1));
  const start = page*size;
  const controls = pages > 1 && (
    <nav aria-label={label + " pages"} className="directory-pages">
      <button type="button" disabled={!page} onClick={()=>setPosition({key:scopeKey,index:page-1})}>Previous</button>
      <span aria-live="polite">{start+1}–{Math.min(start+size,rows.length)} of {rows.length}</span>
      <button type="button" disabled={page+1>=pages} onClick={()=>setPosition({key:scopeKey,index:page+1})}>Next</button>
    </nav>
  );
  return {rows:rows.slice(start,start+size), controls};
}
