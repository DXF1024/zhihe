"""社区沙龙公告：管理员共同维护，登录成员只读已发布内容。"""
import base64
import binascii
from io import BytesIO
from PIL import Image, UnidentifiedImageError
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field, field_validator
import auth
import db

router = APIRouter(prefix='/api/announcements', tags=['announcements'])


class Announcement(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    schedule: str = Field(default='', max_length=200)
    location: str = Field(default='', max_length=300)
    body: str = Field(min_length=1, max_length=10000)
    status: Literal['draft', 'published'] = 'draft'
    revision: int = Field(default=0, ge=0)
    qr_image: str | None = Field(default=None, max_length=1_400_000)

    @field_validator('qr_image')
    @classmethod
    def validate_image(cls, value):
        if not value:
            return value
        try:
            prefix, encoded = value.split(',', 1)
            if prefix not in ('data:image/png;base64', 'data:image/jpeg;base64'):
                raise ValueError()
            raw = base64.b64decode(encoded, validate=True)
            if len(raw) > 1_000_000:
                raise ValueError()
            with Image.open(BytesIO(raw)) as image:
                if image.format not in ('PNG', 'JPEG') or max(image.size) > 2048 or min(image.size) < 1:
                    raise ValueError()
                image.load()
                clean = Image.new('RGB', image.size, 'white')
                if image.mode in ('RGBA', 'LA') or 'transparency' in image.info:
                    rgba = image.convert('RGBA')
                    clean.paste(rgba, mask=rgba.getchannel('A'))
                else:
                    clean.paste(image.convert('RGB'))
                output = BytesIO()
                clean.save(output, format='PNG')
                if output.tell() > 2_000_000:
                    raise ValueError()
                return base64.b64encode(output.getvalue()).decode('ascii')
        except (ValueError, binascii.Error, OSError, UnidentifiedImageError, Image.DecompressionBombError):
            raise ValueError('请上传有效的 PNG/JPEG 二维码，文件不超过 1 MB，宽高不超过 2048 像素')

    @field_validator('title', 'body')
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError('标题和正文不能为空')
        return value.strip()


@router.get('')
def listing(user: dict = Depends(auth.require_user)):
    with db.connection() as conn:
        rows = conn.execute(
            "SELECT id,title,schedule,location,body,status,revision,updated_at,(qr_image != '') AS has_qr FROM salon_announcements "
            "WHERE (? OR status='published') ORDER BY updated_at DESC,id DESC",
            (auth.is_admin(user),),
        ).fetchall()
    return {'items': [dict(row) for row in rows]}


@router.post('')
def create(payload: Announcement, user: dict = Depends(auth.require_admin)):
    with db.connection() as conn:
        cur = conn.execute(
            'INSERT INTO salon_announcements(title,schedule,location,body,status,revision,updated_at,updated_by,qr_image) VALUES(?,?,?,?,?,1,?,?,?)',
            (payload.title,payload.schedule,payload.location,payload.body,payload.status,db.now(),user['id'],payload.qr_image or ''),
        )
        conn.commit()
        return {'id': cur.lastrowid, 'revision': 1}


@router.put('/{announcement_id}')
def update(announcement_id: int, payload: Announcement, user: dict = Depends(auth.require_admin)):
    with db.connection() as conn:
        cur = conn.execute(
            'UPDATE salon_announcements SET title=?,schedule=?,location=?,body=?,status=?,revision=revision+1,updated_at=?,updated_by=?,qr_image=COALESCE(?,qr_image) WHERE id=? AND revision=?',
            (payload.title,payload.schedule,payload.location,payload.body,payload.status,db.now(),user['id'],payload.qr_image,announcement_id,payload.revision),
        )
        if cur.rowcount != 1:
            raise HTTPException(409, '公告已被其他管理员修改，请关闭编辑框并刷新后重新编辑')
        conn.commit()
    return {'id': announcement_id, 'revision': payload.revision+1}


@router.get('/{announcement_id}/qr')
def qr_image(announcement_id: int, user: dict = Depends(auth.require_user)):
    with db.connection() as conn:
        row = conn.execute("SELECT qr_image FROM salon_announcements WHERE id=? AND (? OR status='published')", (announcement_id, auth.is_admin(user))).fetchone()
    if not row or not row['qr_image']:
        raise HTTPException(404, '二维码不存在')
    return Response(base64.b64decode(row['qr_image']), media_type='image/png', headers={'Cache-Control': 'private, no-store'})


@router.delete('/{announcement_id}')
def delete(announcement_id: int, revision: int = Query(ge=1), user: dict = Depends(auth.require_admin)):
    with db.connection() as conn:
        changed = conn.execute('DELETE FROM salon_announcements WHERE id=? AND revision=?', (announcement_id, revision)).rowcount
        if not changed:
            raise HTTPException(409, '公告已被修改或删除，请刷新后重试')
        conn.commit()
    return {'ok': True}
