# Generated manually: add client-reported timestamp to TitleLocation and
# collapse duplicate last_read_position rows created by the old
# non-atomic check-then-create (concurrent /progress/ beacons).

from django.db import migrations, models


def _dedupe_last_read_positions(apps, schema_editor):
    TitleLocation = apps.get_model("libarr", "TitleLocation")
    # Keep the most recently updated row per (user, book), delete the rest.
    for (user_id, book_id) in TitleLocation.objects.filter(
        bookmark_type="last_read_position"
    ).values_list("user_id", "book_id").distinct():
        rows = (
            TitleLocation.objects.filter(
                user_id=user_id, book_id=book_id, bookmark_type="last_read_position"
            )
            .order_by("-last_read_at")
        )
        rows.exclude(pk=rows.first().pk).delete()
        # Baseline the stale-beacon guard on the server-side read time.
        rows.filter(last_reported_at__isnull=True).update(
            last_reported_at=models.F("last_read_at")
        )


def _no_op(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("libarr", "0023_userlog"),
    ]

    operations = [
        migrations.AddField(
            model_name="titlelocation",
            name="last_reported_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.RunPython(_dedupe_last_read_positions, _no_op),
    ]
