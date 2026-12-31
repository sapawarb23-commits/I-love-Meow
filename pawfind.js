// pawfind.js — server-authoritative Foster & Adopt (PawFind) service.
// Reuses the existing pawfind_listings and pawfind_enquiries tables and API
// semantics while adding full owner edit/delete, temperament & adoption
// requirements, applicant name/contact details, and Accept/Decline enquiry flow.

import crypto from 'node:crypto';
import { ApiError, V } from './validate.js';

export const PAWFIND_LISTING_STATUSES = [
  'pending',
  'available',
  'adoption_pending',
  'adopted',
  'unavailable',
  'rejected',
];

export const OWNER_ALLOWED_STATUSES = ['available', 'adoption_pending', 'adopted', 'unavailable'];
export const SUBMITTER_TYPES = ['foster_home', 'rescue_organisation', 'individual_rescuer'];
export const CAT_GENDERS = ['female', 'male', 'unknown'];
export const ENQUIRY_STATUSES = ['new', 'pending', 'accepted', 'declined', 'contacted', 'closed'];
export const OWNER_ENQUIRY_ACTIONS = ['pending', 'accepted', 'declined', 'contacted', 'closed'];

export function parseImageUrls(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function normalizeEnquiryStatus(status) {
  const s = String(status || 'pending').toLowerCase();
  if (s === 'new') return 'pending';
  return s;
}

function shapePublicListing(row, viewerId = null) {
  if (!row) return null;
  const isOwner = !!viewerId && row.submitted_by === viewerId;
  const shaped = {
    id: row.id,
    cat_name: row.cat_name,
    age: row.age,
    gender: row.gender,
    breed: row.breed || '',
    locality: row.locality,
    foster_name: row.foster_name,
    submitter_type: row.submitter_type || 'foster_home',
    description: row.description,
    health_info: row.health_info || '',
    temperament: row.temperament || '',
    adoption_requirements: row.adoption_requirements || '',
    image_urls: parseImageUrls(row.image_urls),
    status: row.status,
    is_available: row.status === 'available',
    is_owner: isOwner,
    created_at: row.created_at,
    updated_at: row.updated_at || row.created_at,
  };
  // Private foster contact details are NEVER exposed publicly — only returned to
  // the listing owner themselves (e.g., to prefill their own edit form).
  if (isOwner) {
    shaped.contact_name = row.contact_name || '';
    shaped.contact_email = row.contact_email || '';
    shaped.contact_phone = row.contact_phone || '';
  }
  return shaped;
}

function validateImageList(raw) {
  const list = Array.isArray(raw) ? raw : [];
  if (list.length > 5) throw new ApiError(400, 'TOO_MANY_IMAGES', 'You can add up to 5 photos.');
  return list
    .map((u) => (typeof u === 'string' ? u.trim() : ''))
    .filter(Boolean)
    .map((u, i) => V.url(u, { field: `image_urls[${i}]` }));
}

export function createPawFindService(db, { sendNotification = null, requireApproval = false } = {}) {
  async function listPublicListings({ locality = '', breed = '', age = '', status = 'public', search = '' } = {}, viewerId = null) {
    const clauses = [];
    const values = [];

    if (status === 'available') {
      clauses.push("status = 'available'");
    } else if (status === 'adopted' || status === 'unavailable' || status === 'adoption_pending') {
      clauses.push('status = ?');
      values.push(status);
    } else {
      // Public discovery shows available, adoption_pending, adopted, and unavailable
      // (never pending-moderation or rejected) so users clearly see when a cat
      // is no longer available.
      clauses.push("status IN ('available', 'adoption_pending', 'adopted', 'unavailable')");
    }

    if (locality && locality.trim()) {
      clauses.push('LOWER(locality) LIKE LOWER(?)');
      values.push(`%${V.requiredString(locality, { field: 'locality', max: 80 }).replace(/[%_]/g, '')}%`);
    }
    if (breed && breed.trim()) {
      clauses.push('LOWER(breed) LIKE LOWER(?)');
      values.push(`%${V.requiredString(breed, { field: 'breed', max: 50 }).replace(/[%_]/g, '')}%`);
    }
    if (age && age.trim()) {
      clauses.push('LOWER(age) LIKE LOWER(?)');
      values.push(`%${V.requiredString(age, { field: 'age', max: 50 }).replace(/[%_]/g, '')}%`);
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = await db.all(
      `SELECT id, submitted_by, submitter_type, cat_name, age, gender, breed, locality,
              foster_name, description, health_info, temperament, adoption_requirements,
              image_urls, status, created_at, updated_at
       FROM pawfind_listings
       ${where}
       ORDER BY CASE WHEN status = 'available' THEN 0 WHEN status = 'adoption_pending' THEN 1 ELSE 2 END ASC,
                created_at DESC
       LIMIT 120`,
      values
    );

    let listings = rows.map((r) => shapePublicListing(r, viewerId));
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      listings = listings.filter((l) =>
        [l.cat_name, l.breed, l.locality, l.age, l.temperament, l.description, l.foster_name]
          .join(' ')
          .toLowerCase()
          .includes(q)
      );
    }
    return listings;
  }

  async function getListingDetail(listingId, viewerId = null) {
    const row = await db.get('SELECT * FROM pawfind_listings WHERE id = ?', [listingId]);
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'This adoption listing could not be found.');
    const isOwner = !!viewerId && row.submitted_by === viewerId;
    if ((row.status === 'pending' || row.status === 'rejected') && !isOwner) {
      throw new ApiError(404, 'NOT_FOUND', 'This adoption listing is not available.');
    }

    const listing = shapePublicListing(row, viewerId);
    let myEnquiry = null;
    if (viewerId && !isOwner) {
      const existing = await db.get(
        'SELECT id, status, message, created_at, updated_at FROM pawfind_enquiries WHERE listing_id = ? AND adopter_id = ?',
        [listingId, viewerId]
      );
      if (existing) {
        myEnquiry = {
          id: existing.id,
          status: normalizeEnquiryStatus(existing.status),
          message: existing.message,
          created_at: existing.created_at,
          updated_at: existing.updated_at,
        };
      }
    }
    return { listing, my_enquiry: myEnquiry };
  }

  async function createListing(user, body = {}) {
    if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Log in to create a foster or adoption listing.');

    const submitterType = V.oneOf(
      body.submitter_type || 'foster_home',
      SUBMITTER_TYPES,
      { field: 'submitter_type' }
    );
    const catName = V.requiredString(body.cat_name, { field: 'cat_name', max: 50 });
    const age = V.requiredString(body.age, { field: 'age', max: 50 });
    const gender = V.oneOf(body.gender || 'unknown', CAT_GENDERS, { field: 'gender' });
    const breed = V.optionalString(body.breed, { field: 'breed', max: 50 });
    const locality = V.requiredString(body.locality, { field: 'locality', max: 80 });
    const fosterName = V.requiredString(body.foster_name || user.username, { field: 'foster_name', max: 100 });
    const description = V.requiredString(body.description, { field: 'description', max: 1500 });
    const healthInfo = V.optionalString(body.health_info, { field: 'health_info', max: 1000 });
    const temperament = V.optionalString(body.temperament, { field: 'temperament', max: 500 });
    const adoptionRequirements = V.optionalString(body.adoption_requirements, { field: 'adoption_requirements', max: 1000 });
    const contactName = V.requiredString(body.contact_name || user.username, { field: 'contact_name', max: 100 });
    const contactEmail = V.email(body.contact_email || user.email, { field: 'contact_email' });
    const contactPhone = V.optionalString(body.contact_phone, { field: 'contact_phone', max: 30 });
    const cleanImages = validateImageList(body.image_urls);

    // Server-determined initial status (never trust client-supplied status).
    const initialStatus = requireApproval ? 'pending' : 'available';
    const id = crypto.randomUUID();

    return await db.withTransaction(async (tx) => {
      await tx.run(
        `INSERT INTO pawfind_listings
          (id, submitted_by, submitter_type, cat_name, age, gender, breed, locality,
           foster_name, description, health_info, temperament, adoption_requirements,
           image_urls, contact_name, contact_email, contact_phone, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, user.id, submitterType, catName, age, gender, breed, locality,
          fosterName, description, healthInfo, temperament, adoptionRequirements,
          JSON.stringify(cleanImages), contactName, contactEmail, contactPhone, initialStatus,
        ]
      );
      const created = await tx.get('SELECT * FROM pawfind_listings WHERE id = ?', [id]);
      return {
        ok: true,
        id,
        status: initialStatus,
        listing: shapePublicListing(created, user.id),
        message: initialStatus === 'pending'
          ? 'Thanks! Your listing has been submitted for review.'
          : `${catName} is now listed for adoption! 🐾`,
      };
    });
  }

  async function updateOwnerListing(user, listingId, body = {}) {
    if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Log in to edit your listing.');

    return await db.withTransaction(async (tx) => {
      const existing = await tx.get('SELECT * FROM pawfind_listings WHERE id = ?', [listingId]);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Adoption listing not found.');
      if (existing.submitted_by !== user.id) {
        throw new ApiError(403, 'FORBIDDEN', 'Only the listing owner can edit this listing.');
      }

      const fields = [];
      const values = [];

      if (body.submitter_type !== undefined) {
        fields.push('submitter_type = ?');
        values.push(V.oneOf(body.submitter_type, SUBMITTER_TYPES, { field: 'submitter_type' }));
      }
      if (body.cat_name !== undefined) {
        fields.push('cat_name = ?');
        values.push(V.requiredString(body.cat_name, { field: 'cat_name', max: 50 }));
      }
      if (body.age !== undefined) {
        fields.push('age = ?');
        values.push(V.requiredString(body.age, { field: 'age', max: 50 }));
      }
      if (body.gender !== undefined) {
        fields.push('gender = ?');
        values.push(V.oneOf(body.gender, CAT_GENDERS, { field: 'gender' }));
      }
      if (body.breed !== undefined) {
        fields.push('breed = ?');
        values.push(V.optionalString(body.breed, { field: 'breed', max: 50 }));
      }
      if (body.locality !== undefined) {
        fields.push('locality = ?');
        values.push(V.requiredString(body.locality, { field: 'locality', max: 80 }));
      }
      if (body.foster_name !== undefined) {
        fields.push('foster_name = ?');
        values.push(V.requiredString(body.foster_name, { field: 'foster_name', max: 100 }));
      }
      if (body.description !== undefined) {
        fields.push('description = ?');
        values.push(V.requiredString(body.description, { field: 'description', max: 1500 }));
      }
      if (body.health_info !== undefined) {
        fields.push('health_info = ?');
        values.push(V.optionalString(body.health_info, { field: 'health_info', max: 1000 }));
      }
      if (body.temperament !== undefined) {
        fields.push('temperament = ?');
        values.push(V.optionalString(body.temperament, { field: 'temperament', max: 500 }));
      }
      if (body.adoption_requirements !== undefined) {
        fields.push('adoption_requirements = ?');
        values.push(V.optionalString(body.adoption_requirements, { field: 'adoption_requirements', max: 1000 }));
      }
      if (body.contact_name !== undefined) {
        fields.push('contact_name = ?');
        values.push(V.requiredString(body.contact_name, { field: 'contact_name', max: 100 }));
      }
      if (body.contact_email !== undefined) {
        fields.push('contact_email = ?');
        values.push(V.email(body.contact_email, { field: 'contact_email' }));
      }
      if (body.contact_phone !== undefined) {
        fields.push('contact_phone = ?');
        values.push(V.optionalString(body.contact_phone, { field: 'contact_phone', max: 30 }));
      }
      if (body.image_urls !== undefined) {
        fields.push('image_urls = ?');
        values.push(JSON.stringify(validateImageList(body.image_urls)));
      }
      if (body.status !== undefined) {
        // Owners cannot self-approve a rejected/pending moderation listing if moderation is enabled.
        if ((existing.status === 'pending' || existing.status === 'rejected') && requireApproval) {
          throw new ApiError(403, 'FORBIDDEN', 'This listing is awaiting administrator review.');
        }
        fields.push('status = ?');
        values.push(V.oneOf(body.status, OWNER_ALLOWED_STATUSES, { field: 'status' }));
      }

      if (!fields.length) throw new ApiError(400, 'NO_CHANGES', 'No valid fields provided to update.');
      fields.push("updated_at = datetime('now')");

      await tx.run(
        `UPDATE pawfind_listings SET ${fields.join(', ')} WHERE id = ? AND submitted_by = ?`,
        [...values, listingId, user.id]
      );
      const updated = await tx.get('SELECT * FROM pawfind_listings WHERE id = ?', [listingId]);
      return { ok: true, listing: shapePublicListing(updated, user.id) };
    });
  }

  async function updateOwnerListingStatus(user, listingId, status) {
    if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Log in to update your listing.');
    const cleanStatus = V.oneOf(status, OWNER_ALLOWED_STATUSES, { field: 'status' });

    return await db.withTransaction(async (tx) => {
      const existing = await tx.get('SELECT id, submitted_by, status FROM pawfind_listings WHERE id = ?', [listingId]);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'That listing was not found.');
      if (existing.submitted_by !== user.id) {
        throw new ApiError(403, 'FORBIDDEN', 'Only the listing owner can change its availability.');
      }
      if ((existing.status === 'pending' || existing.status === 'rejected') && requireApproval) {
        throw new ApiError(403, 'FORBIDDEN', 'This listing is awaiting administrator review.');
      }
      await tx.run(
        "UPDATE pawfind_listings SET status = ?, updated_at = datetime('now') WHERE id = ? AND submitted_by = ?",
        [cleanStatus, listingId, user.id]
      );
      return { ok: true, status: cleanStatus };
    });
  }

  async function deleteOwnerListing(user, listingId) {
    if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Log in to delete your listing.');

    return await db.withTransaction(async (tx) => {
      const existing = await tx.get('SELECT id, submitted_by FROM pawfind_listings WHERE id = ?', [listingId]);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Adoption listing not found.');
      if (existing.submitted_by !== user.id) {
        throw new ApiError(403, 'FORBIDDEN', 'Only the listing owner can delete this listing.');
      }
      await tx.run('DELETE FROM pawfind_listings WHERE id = ? AND submitted_by = ?', [listingId, user.id]);
      return { ok: true };
    });
  }

  async function submitEnquiry(user, listingId, body = {}) {
    if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Log in to send an adoption enquiry.');

    const applicantName = V.requiredString(body.applicant_name || user.username, { field: 'applicant_name', max: 100 });
    const contactDetails = V.optionalString(body.contact_details ?? body.phone, { field: 'contact_details', max: 150 });
    const phone = V.optionalString(body.phone, { field: 'phone', max: 30 });
    const message = V.requiredString(body.message, { field: 'message', max: 1200 });

    const created = await db.withTransaction(async (tx) => {
      const listing = await tx.get(
        'SELECT id, submitted_by, contact_email, cat_name, foster_name, status FROM pawfind_listings WHERE id = ?',
        [listingId]
      );
      if (!listing) throw new ApiError(404, 'NOT_FOUND', 'This adoption listing could not be found.');
      if (listing.submitted_by === user.id) {
        throw new ApiError(400, 'OWN_LISTING', 'You cannot send an adoption enquiry for your own listing.');
      }
      if (listing.status !== 'available') {
        throw new ApiError(400, 'LISTING_UNAVAILABLE', 'This cat is no longer available for new enquiries.');
      }

      const existing = await tx.get(
        'SELECT id, status FROM pawfind_enquiries WHERE listing_id = ? AND adopter_id = ?',
        [listingId, user.id]
      );
      if (existing) {
        throw new ApiError(409, 'ALREADY_ENQUIRED', 'You have already sent an enquiry for this cat. Check your Foster & Adopt inbox for updates.');
      }

      const id = crypto.randomUUID();
      await tx.run(
        `INSERT INTO pawfind_enquiries (id, listing_id, adopter_id, applicant_name, contact_details, phone, message, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
        [id, listingId, user.id, applicantName, contactDetails || user.email || '', phone || contactDetails.slice(0, 30), message]
      );
      return { id, listing };
    });

    if (typeof sendNotification === 'function') {
      void Promise.resolve(
        sendNotification({
          to: created.listing.contact_email,
          catName: created.listing.cat_name,
          fosterName: created.listing.foster_name,
          adopterName: applicantName,
        })
      ).catch(() => console.warn('[PawFind] Email notification could not be sent.'));
    }

    return {
      ok: true,
      id: created.id,
      status: 'pending',
      message: 'Your adoption enquiry has been sent to the foster home!',
    };
  }

  async function getInbox(user) {
    if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Log in to view your Foster & Adopt inbox.');

    const receivedRows = await db.all(
      `SELECT e.id, e.applicant_name, e.contact_details, e.message, e.phone, e.status, e.created_at, e.updated_at,
              l.id AS listing_id, l.cat_name, l.locality, l.status AS listing_status,
              l.image_urls AS listing_images,
              u.username AS adopter_username, u.email AS adopter_email
       FROM pawfind_enquiries e
       JOIN pawfind_listings l ON l.id = e.listing_id
       JOIN users u ON u.id = e.adopter_id
       WHERE l.submitted_by = ?
       ORDER BY e.created_at DESC LIMIT 100`,
      [user.id]
    );

    const sentRows = await db.all(
      `SELECT e.id, e.applicant_name, e.contact_details, e.message, e.status, e.created_at, e.updated_at,
              l.id AS listing_id, l.cat_name, l.locality, l.foster_name,
              l.status AS listing_status, l.image_urls AS listing_images
       FROM pawfind_enquiries e
       JOIN pawfind_listings l ON l.id = e.listing_id
       WHERE e.adopter_id = ?
       ORDER BY e.created_at DESC LIMIT 100`,
      [user.id]
    );

    const myListingRows = await db.all(
      `SELECT id, submitted_by, submitter_type, cat_name, age, gender, breed, locality,
              foster_name, description, health_info, temperament, adoption_requirements,
              image_urls, contact_name, contact_email, contact_phone, status, created_at, updated_at
       FROM pawfind_listings
       WHERE submitted_by = ?
       ORDER BY created_at DESC LIMIT 100`,
      [user.id]
    );

    return {
      received: receivedRows.map((r) => ({
        ...r,
        applicant_name: r.applicant_name || r.adopter_username,
        contact_details: r.contact_details || r.phone || r.adopter_email,
        status: normalizeEnquiryStatus(r.status),
        listing_images: parseImageUrls(r.listing_images),
      })),
      sent: sentRows.map((r) => ({
        ...r,
        status: normalizeEnquiryStatus(r.status),
        listing_images: parseImageUrls(r.listing_images),
      })),
      myListings: myListingRows.map((r) => shapePublicListing(r, user.id)),
    };
  }

  async function updateEnquiryStatus(user, enquiryId, nextStatus) {
    if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Log in to manage enquiries.');
    const cleanStatus = V.oneOf(nextStatus, OWNER_ENQUIRY_ACTIONS, { field: 'status' });

    return await db.withTransaction(async (tx) => {
      const row = await tx.get(
        `SELECT e.id, e.listing_id, l.submitted_by
         FROM pawfind_enquiries e
         JOIN pawfind_listings l ON l.id = e.listing_id
         WHERE e.id = ?`,
        [enquiryId]
      );
      if (!row) throw new ApiError(404, 'NOT_FOUND', 'Enquiry not found.');
      if (row.submitted_by !== user.id) {
        throw new ApiError(403, 'FORBIDDEN', 'Only the listing owner can respond to this enquiry.');
      }

      await tx.run(
        "UPDATE pawfind_enquiries SET status = ?, updated_at = datetime('now') WHERE id = ?",
        [cleanStatus, enquiryId]
      );
      return { ok: true, id: enquiryId, status: normalizeEnquiryStatus(cleanStatus) };
    });
  }

  return {
    listPublicListings,
    getListingDetail,
    createListing,
    updateOwnerListing,
    updateOwnerListingStatus,
    deleteOwnerListing,
    submitEnquiry,
    getInbox,
    updateEnquiryStatus,
  };
}
