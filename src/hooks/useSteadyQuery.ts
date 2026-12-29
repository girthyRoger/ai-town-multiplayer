import { useQuery_experimental as useResult } from 'convex/react';
import { FunctionReference, FunctionReturnType, getFunctionName } from 'convex/server';
import { convexToJson } from 'convex/values';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { noteTrouble } from '../trouble.ts';
import { AskAgain } from './askAgain.ts';

const again = new AskAgain();

/**
 * What the server answers, as Convex's own `useQuery`, but for a request it fails: `useQuery` throws then, which takes the whole
 * page down (town-h8t), and a busy server fails some. Here the last answer to the same request stays, and it is asked for again.
 * All of the page asks with this one.
 */
export function useSteadyQuery<Query extends FunctionReference<'query'>>(
  query: Query,
  args: Query['_args'] | 'skip' = {},
): FunctionReturnType<Query> | undefined {
  const key = args === 'skip' ? undefined : `${getFunctionName(query)} ${JSON.stringify(convexToJson(args))}`;
  const resting = useSyncExternalStore(again.subscribe, () => key !== undefined && again.resting(key));
  const sent = useResult({ query, args: resting ? 'skip' : args });
  const last = useRef<{ key?: string; answer?: FunctionReturnType<Query> }>({});
  if (sent.status === 'success') last.current = { key, answer: sent.data };
  const error = sent.status === 'error' ? sent.error : undefined;
  useEffect(() => {
    if (!key) return;
    if (error) {
      noteTrouble('request', `${key}: ${error.message}`);
      again.hasFailed(key);
    } else if (sent.status === 'success') again.hasCome(key);
  }, [key, error, sent.status]);
  return key !== undefined && last.current.key === key ? last.current.answer : undefined;
}
