// La migración 038 se puede deshacer y volver a aplicar, y el esquema queda como estaba.
import { it, expect } from 'vitest'
import { crearBaseKyrios, crearUsuarioAuth, como, rpc, leerSql, filas } from './helpers.js'

const firma = (db) => filas(db, `
  SELECT 'f:' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')=' || md5(pg_get_functiondef(p.oid)) AS x
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname NOT LIKE '%trgm%' AND p.proname NOT IN ('similarity','word_similarity','strict_word_similarity','show_limit','set_limit','show_trgm','similarity_op','word_similarity_op','strict_word_similarity_op','similarity_dist','word_similarity_dist_op','strict_word_similarity_dist_op','word_similarity_commutator_op','word_similarity_dist_commutator_op','strict_word_similarity_commutator_op','strict_word_similarity_dist_commutator_op')
  UNION ALL SELECT 'c:' || table_name || '.' || column_name || ':' || is_nullable || ':' || coalesce(column_default, '') FROM information_schema.columns WHERE table_schema = 'public'
  UNION ALL SELECT 'k:' || conrelid::regclass || ':' || pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace = 'public'::regnamespace
  UNION ALL SELECT 'p:' || tablename || ':' || policyname FROM pg_policies WHERE schemaname = 'public'
  UNION ALL SELECT 't:' || tgrelid::regclass || ':' || tgname FROM pg_trigger WHERE NOT tgisinternal
  ORDER BY 1`)

it('038 ida y vuelta deja el esquema igual', async () => {
  let antes
  const db = await crearBaseKyrios({ antes: async (d) => { antes = await firma(d) } })
  await crearUsuarioAuth(db, '00000000-0000-0000-0000-0000000000e1', 'x@y.com')
  await como(db, '00000000-0000-0000-0000-0000000000e1', () => rpc(db, 'crear_cuenta', ['Prueba']))
  await db.exec(leerSql('supabase/migrations/038_kyrios_multicuenta.down.sql'))
  const despues = await firma(db)
  expect(despues.map((r) => r.x)).toEqual(antes.map((r) => r.x))
  await db.exec(leerSql('supabase/migrations/038_kyrios_multicuenta.sql'))
})
