/**
 * Runs an existing Express controller for the admin AI assistant, so an AI action follows exactly the same
 * business rules as the admin screens (Super Admin guards, official emails, roll numbers, placement, ...).
 *
 * The route-level checks (requireAuth, requirePermission, express-validator) do not run here: the admin agent
 * checks the permission itself and validates the input with zod before it calls this.
 *
 * Resolves { status, body } and never rejects.
 */
function invokeController(handler, { actor, app, sub, params = {}, body = {}, query = {}, file = null }) {
  return new Promise((resolve) => {
    let statusCode = 200;
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    const req = {
      user: { sub: String(sub || actor._id), role: actor.role },
      authUser: actor,
      adminUser: actor,
      params: { ...params },
      // Controllers may change the body (updateUser deletes fields for self-edits): give them a copy.
      body: JSON.parse(JSON.stringify(body)),
      query: { ...query },
      // An upload, shaped like multer's req.file ({ buffer, originalname, size }).
      ...(file ? { file } : {}),
      app,
      headers: {},
      ip: 'admin-agent',
      get: () => '',
    };
    const res = {
      status(code) { statusCode = code; return res; },
      json(payload) { finish({ status: statusCode, body: payload }); return res; },
      send(payload) { finish({ status: statusCode, body: payload }); return res; },
      set() { return res; },
      setHeader() { return res; },
      end() { finish({ status: statusCode, body: null }); return res; },
    };
    const next = (err) => {
      if (err) {
        const status = err.status || err.statusCode || (err.name === 'ValidationError' || err.name === 'CastError' ? 400 : 500);
        finish({ status, body: { error: status === 500 ? 'The action failed on the server.' : err.message }, err });
      } else {
        finish({ status: 500, body: { error: 'The action did not return a result.' } });
      }
    };
    Promise.resolve()
      .then(() => handler(req, res, next))
      .then(() => {
        // An async handler that returned without answering (should not happen): report it instead of hanging.
        if (!done) setImmediate(() => finish({ status: 500, body: { error: 'The action did not return a result.' } }));
      })
      .catch(next);
  });
}

module.exports = { invokeController };
