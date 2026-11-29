import {cookies} from 'next/headers';
import {Portal} from './portal';
export default async function Home(){const jar=await cookies();return <Portal initialSession={jar.has('ws_access')||jar.has('ws_refresh')}/>;}
