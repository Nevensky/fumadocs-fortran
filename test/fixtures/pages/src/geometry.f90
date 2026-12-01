!> Points and their moves: see [[install(page)]] and |page|/tutorial/index.html.
module geometry
  implicit none
  !> A point in the plane.
  type :: point
    real :: x = 0, y = 0
  end type point
contains
  !> Moves a point.
  subroutine move(p, dx, dy)
    type(point), intent(inout) :: p
    real, intent(in) :: dx, dy
    p%x = p%x + dx
    p%y = p%y + dy
  end subroutine move
end module geometry
