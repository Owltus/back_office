import { Skeleton } from '#/components/ui/skeleton.tsx'
import { EnteteSquelette } from '#/components/shared/skeleton/shapes/primitives.tsx'

/** Lignes des places du parking (`ParkingBoard.tsx`, constantes relevées). */
const PARKING_LABEL_W = 56

const PARKING_HEADER_H = 52

const PARKING_ROW_H = 44

const PARKING_PLACES = 14

/**
 * Parking (`ParkingBoard.tsx`) : en-tête, puis la carte des places (colonne
 * fixe de 56 px, 14 rangées de 44 px sous un en-tête de 52 px). Sans `max-w` :
 * la page occupe toute la largeur.
 */
export function FormeParking({
  corpsSeul = false,
  hauteur = PARKING_HEADER_H + PARKING_PLACES * PARKING_ROW_H,
}: {
  /** Seulement le corps de la grille (zone des jours), sans en-tête ni colonne
   * des places : pour le chargement interne de `ParkingBoard`. */
  corpsSeul?: boolean
  /** Hauteur réelle du corps (`headerH + SPOTS * rowH`, calculée par le board). */
  hauteur?: number
}) {
  if (corpsSeul)
    return (
      <div className="p-3" style={{ height: hauteur }} aria-hidden="true">
        <Skeleton className="h-full w-full rounded-xl" />
      </div>
    )
  return (
    <div
      className="parking-doc flex min-h-0 min-w-0 flex-1 flex-col gap-4"
      aria-hidden="true"
    >
      <EnteteSquelette
        actions={
          <>
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="size-8 rounded-md" />
          </>
        }
      />
      <div className="flex rounded-2xl border border-border bg-card">
        <div
          className="min-h-0 shrink-0 border-r border-border"
          style={{ width: PARKING_LABEL_W }}
        >
          <div
            className="flex items-center justify-center"
            style={{ height: PARKING_HEADER_H }}
          >
            <Skeleton className="h-3 w-10" />
          </div>
          {Array.from({ length: PARKING_PLACES }).map((_, i) => (
            <div
              key={i}
              className="flex items-center justify-center border-t border-border"
              style={{ height: PARKING_ROW_H }}
            >
              <Skeleton className="h-3.5 w-5" />
            </div>
          ))}
        </div>
        <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
          <div
            className="p-3"
            style={{
              height: PARKING_HEADER_H + PARKING_PLACES * PARKING_ROW_H,
            }}
          >
            <Skeleton className="h-full rounded-xl" />
          </div>
        </div>
      </div>
    </div>
  )
}
