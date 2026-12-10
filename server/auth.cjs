const {createHmac, randomBytes, scrypt, timingSafeEqual} = require('node:crypto');
const {promisify} = require('node:util');
const derive = promisify(scrypt);
const ttl = 8 * 60 * 60;

async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + (await derive(password, salt, 64)).toString('hex');
}

async function verifyPassword(password, encoded) {
  const [salt, hash] = encoded.split(':');
  return timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from((await hashPassword(password, salt)).split(':')[1], 'hex'));
}

function signSession(claims, secret) {
  const head = Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url');
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const data = head + '.' + body;
  return data + '.' + createHmac('sha256',secret).update(data).digest('base64url');
}

function readSession(token, secret) {
  if (typeof token!=='string' || token.length>4096) return null;
  const [head,body,signature,...rest] = token.split('.');
  if (!head || !body || !signature || rest.length || !/^[\w-]+$/.test(signature)) return null;
  const expected = createHmac('sha256',secret).update(head+'.'+body).digest();
  const actual = Buffer.from(signature,'base64url');
  if (actual.length!==expected.length || !timingSafeEqual(actual,expected)) return null;
  try {
    const header=JSON.parse(Buffer.from(head,'base64url'));
    const claims=JSON.parse(Buffer.from(body,'base64url'));
    const now=Math.floor(Date.now()/1000);
    return header.alg==='HS256' && header.typ==='JWT' && claims.iss==='germate' && claims.aud==='germate-web' &&
      Number.isInteger(claims.exp) && claims.exp>now && Number.isInteger(claims.iat) && claims.iat<=now && claims.exp-claims.iat<=ttl &&
      ['sub','jti','tenant_id','project_id','discipline_id','role_id'].every(k=>typeof claims[k]==='string' && claims[k]) ? claims : null;
  } catch { return null; }
}

const context = claims => [claims.tenant_id,claims.project_id,claims.discipline_id];

function checkPermission(module, action) {
  return async (db, claims) => {
    if (!claims) return false;
    const member=await db.prepare(`SELECT 1 FROM user_project_access a JOIN users u ON u.id=a.user_id
      WHERE a.user_id=? AND a.tenant_id=? AND a.project_id=? AND a.discipline_id=? AND a.role_id=? AND u.enabled=1`)
      .get(claims.sub,...context(claims),claims.role_id);
    if (!member) return false;
    if(claims.discipline_id==='ALL' && !await db.prepare("SELECT 1 FROM role_scope WHERE role_id=? AND scope='ALL_DISCIPLINES'").get(claims.role_id)) return false;
    return Boolean(await db.prepare(`SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id
      WHERE rp.role_id=? AND p.module=? AND p.action=?`).get(claims.role_id,module,action));
  };
}

module.exports = {hashPassword,verifyPassword,signSession,readSession,checkPermission,context,ttl};
