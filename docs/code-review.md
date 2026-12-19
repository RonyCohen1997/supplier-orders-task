# Part 4a: code review of `SuppliersController`

**Fix first: line 10, SQL injection.** Anyone who can call the endpoint can read or destroy the whole database with one request, without logging in. Every other issue is a bug or a performance problem; this one is a security hole.

| # | Line | Problem | Why it matters | Fix |
|---|---|---|---|---|
| 1 | **10** | **SQL injection**: `name` is concatenated into raw SQL. | `?name=x' ; DROP TABLE Orders; --` runs as SQL, and `' OR 1=1 --` dumps the table. | Never build SQL from input. Use LINQ, which EF parameterizes: `_db.Suppliers.Where(s => EF.Functions.Like(s.Name, $"%{name}%"))`. If raw SQL is needed, use `FromSqlInterpolated`, which turns `{name}` into a parameter. Also escape `%` and `_` in `name`, so a user can't send `%` and match everything. |
| 2 | 5 | **Static `DbContext`**: one instance shared by every request, forever. | `DbContext` is not thread-safe. Two requests at once fail with *"A second operation was started on this context"*. Its change tracker keeps every entity it ever loaded, so memory grows and reads return stale data. It is never disposed, and it bypasses DI and configuration. | Register it with `AddDbContext` (scoped, one per request) and inject it through the constructor. |
| 3 | 22–23 | `Find(id)` returns `null` for an unknown id, and `Remove(null)` throws. | Combined with line 26, deleting a supplier that doesn't exist returns **200 OK**. | `if (s is null) return NotFound();` |
| 4 | 26–27 | **`catch (Exception) { }` swallows every error**, then `return Ok()`. | A failed delete (missing row, FK violation, DB down) still reports success. Nothing is logged, so the bug is invisible. | Remove the try/catch, and let the global exception handler log and return 500. Catch only what you can handle: `DbUpdateException` from the FK becomes **409 Conflict** ("supplier has orders"). On success return **204 No Content**. |
| 5 | 11 | **`.ToListAsync().Result`**: blocks a thread while it waits on async I/O ("sync over async"). | Under load, the threads waiting on the database run the thread pool dry and every request slows down. Errors also come wrapped in `AggregateException`. | Make the action `async Task<IActionResult>` and `await ... .ToListAsync(cancellationToken)`. The same applies to `SaveChanges` on line 24: use `await SaveChangesAsync()`. |
| 6 | 12–13 | **N+1 queries**: one query for suppliers, then one more query per supplier for its orders. | 100 matching suppliers means 101 queries. This is the same pattern as the incident in 4b. | One query: `.Include(s => s.Orders)`, or better, a `Select` projection of only the needed fields. |
| 7 | 8, 11, 13 | **No input validation and no limits.** `name` can be null or empty, which matches every supplier (`LIKE '%%'`). Results have no paging, and each supplier comes with all of its orders. | One request can load every supplier with its whole order history into memory. | Make `name` required with a minimum and maximum length, page the results (`Take`), and cap the orders returned or leave them out of search results. |
| 8 | 14 | **EF entities returned directly.** | Every column is exposed, including anything added to the entity later. `Supplier.Orders[].Supplier` is a cycle, so `System.Text.Json` throws on serialization or the payload explodes. | Return a DTO made with `Select(s => new SupplierDto(...))`. This also fixes #6. |
| 9 | 17–24 | **Deleting a supplier is a hard delete with no checks.** | If orders reference the supplier, either the FK blocks it, or a cascade delete **wipes purchase history**. That's usually not acceptable for financial records. There is also no `[Authorize]`, so anyone can delete. | Soft delete (`IsActive = false`), or return 409 while orders exist. Restrict the action to an admin role. |

Other details: `SELECT *` on line 10 reads every column, so select only what the response needs. Line 27 should be `NoContent()`.

## Rewritten

```csharp
[ApiController]
[Route("api/suppliers")]
public class SuppliersController(AppDbContext db) : ControllerBase   // scoped DbContext via DI (#2)
{
    [HttpGet("search")]
    public async Task<ActionResult<List<SupplierDto>>> Search(
        [FromQuery, Required, StringLength(100, MinimumLength = 2)] string name,   // (#7)
        CancellationToken ct)
    {
        var pattern = "%" + EscapeLike(name) + "%";
        return await db.Suppliers
            .Where(s => EF.Functions.Like(s.Name, pattern, "\\"))   // parameterized (#1)
            .OrderBy(s => s.Name)
            .Take(50)                                                  // (#7)
            .Select(s => new SupplierDto(s.Id, s.Name, s.Orders.Count()))   // one query, a DTO (#6, #8)
            .ToListAsync(ct);                                          // awaited (#5)
    }

    [HttpDelete("{id:int}")]
    [Authorize(Roles = "Admin")]                                       // (#9)
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        var supplier = await db.Suppliers.FindAsync([id], ct);
        if (supplier is null) return NotFound();                       // (#3)
        if (await db.Orders.AnyAsync(o => o.SupplierId == id, ct))
            return Conflict("Supplier has orders; deactivate it instead.");   // (#9)

        db.Suppliers.Remove(supplier);
        await db.SaveChangesAsync(ct);                                 // errors reach the global handler (#4)
        return NoContent();
    }

    private static string EscapeLike(string s) =>
        s.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");
}
```

The same rules are in this repo's Node API. `orders.service.ts` passes every value as a `$n` parameter, loads orders and suppliers in one `JOIN`, and returns 404/409 explicitly instead of swallowing errors.
