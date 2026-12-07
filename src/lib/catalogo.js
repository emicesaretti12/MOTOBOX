// Motos que vinieron del catálogo oficial de cada marca (cargadas desde sus webs): no son stock propio.
export const esCatalogo = (moto) => typeof moto?.notas === 'string' && moto.notas.startsWith('Catálogo oficial')

// Las fotos sin fondo tienen una versión liviana de 640 px para listas y tarjetas.
export const miniatura = (url) =>
  typeof url === 'string' ? url.replace(/(\/motos\/png\/[0-9a-f-]{36})-p1\.png$/, '$1-t1.png') : url
