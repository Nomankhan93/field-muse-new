type Page<T> = {data:T[] | null; error:{message:string} | null; count:number | null};

// Each query must have a unique final sort key. Advance by actual rows
// returned because the server may enforce a smaller maximum page size.
export async function readDirectory<T>(
  fetchPage:(start:number,end:number)=>PromiseLike<Page<T>>,
  key:(row:T)=>string,
  current:()=>boolean,
):Promise<T[]> {
  const rows:T[] = [];
  const seen = new Set<string>();
  let total:number | null = null;
  while (current()) {
    const {data,error,count} = await fetchPage(rows.length,rows.length+249);
    if (error) throw error;
    if (!current()) return [];
    if (total === null) total = count;
    if (total === null || count !== total || !data || (!data.length && rows.length < total))
      throw new Error("Directory changed or is incomplete. Refresh to retry.");
    for (const row of data) {
      const id=key(row);
      if (seen.has(id)) throw new Error("Directory changed during loading. Refresh to retry.");
      seen.add(id);
      rows.push(row);
    }
    if (rows.length === total) return rows;
    if (rows.length > total) throw new Error("Directory count changed. Refresh to retry.");
  }
  return [];
}

// Share a single in-flight read across navigation and bootstrap. Resetting
// revokes its right to publish, even if the transport completes later.
export function directoryCache<T>() {
  let generation = 0;
  let ready = false;
  let pending: Promise<void> | undefined;
  return {
    get loaded() { return ready; },
    reset() {
      generation++;
      ready = false;
      pending = undefined;
    },
    load(
      fetchPage: Parameters<typeof readDirectory<T>>[0],
      key: (row:T)=>string,
      publish: (rows:T[])=>void,
      report: (message:string)=>void,
    ) {
      if (pending) return pending;
      if (ready) return Promise.resolve();
      const epoch = generation;
      const current = () => epoch === generation;
      pending = readDirectory(fetchPage,key,current)
        .then(rows => {
          if (!current()) return;
          publish(rows);
          ready = true;
        })
        .catch(error => {
          if (current()) report(error.message);
        })
        .finally(() => {
          if (current()) pending = undefined;
        });
      return pending;
    },
  };
}
