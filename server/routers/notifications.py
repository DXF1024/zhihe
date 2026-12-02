"""通知中心：采纳通知、新对接申请、联系方式打不通反馈等。"""

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

import auth
import db

router = APIRouter(prefix="/api/notifications", tags=["notifications"],
                   dependencies=[Depends(auth.require_user)])


@router.get("")
def list_notifications(limit: int = 30, offset: int = Query(0,ge=0), user: dict = Depends(auth.require_user)):
    with db.connection() as conn:
        rows = conn.execute(
            "SELECT * FROM notifications WHERE user_id=? AND deleted_at='' ORDER BY updated_at DESC,id DESC LIMIT ? OFFSET ?",
            (user["id"], max(1, min(limit, 100))+1, offset),
        ).fetchall()
        unread = conn.execute(
            "SELECT COUNT(*) c FROM notifications WHERE user_id=? AND deleted_at='' AND read_at=''", (user["id"],)
        ).fetchone()["c"]
    size=max(1,min(limit,100))
    return {"items": [dict(r) for r in rows[:size]], "unread": unread,"has_more":len(rows)>size,"offset":offset}


@router.patch("/{notif_id}/read")
def mark_read(notif_id: int, revision: int | None = Query(None,ge=1), user: dict = Depends(auth.require_user)):
    with db.connection() as conn:
        row = conn.execute("SELECT * FROM notifications WHERE id=? AND user_id=? AND deleted_at=''", (notif_id, user["id"])).fetchone()
        if not row:
            raise HTTPException(404, "通知不存在")
        conn.execute("UPDATE notifications SET read_at=? WHERE id=? AND (? IS NULL OR revision=?)", (db.now(), notif_id,revision,revision))
        conn.commit()
    return {"ok": True}


class SeenNotice(BaseModel):
    id: int
    revision: int = Field(ge=1)


class ReadThrough(BaseModel):
    through_id: int | None = Field(default=None, ge=0)
    items: list[SeenNotice] | None = Field(default=None,max_length=100)


@router.post("/read-all")
def mark_all_read(payload: ReadThrough | None = None, user: dict = Depends(auth.require_user)):
    with db.connection() as conn:
        if payload and payload.items is not None:
            for item in payload.items:
                conn.execute("UPDATE notifications SET read_at=? WHERE user_id=? AND id=? AND revision=? AND deleted_at=''",(db.now(),user['id'],item.id,item.revision))
        else:
            conn.execute("UPDATE notifications SET read_at=? WHERE user_id=? AND deleted_at='' AND read_at='' AND (? IS NULL OR id<=?)",
                         (db.now(),user['id'],payload.through_id if payload else None,payload.through_id if payload else None))
        conn.commit()
    return {"ok": True}


class DeleteNotifications(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=100)


@router.post("/delete")
def delete_notifications(payload: DeleteNotifications, user: dict = Depends(auth.require_user)):
    ids=list(set(payload.ids))
    placeholders=','.join('?' for _ in ids)
    with db.connection() as conn:
        count=conn.execute(f"UPDATE notifications SET deleted_at=? WHERE user_id=? AND deleted_at='' AND id IN ({placeholders})",
                           (db.now(),user['id'],*ids)).rowcount
        conn.commit()
    return {'ok':True,'deleted':count}
